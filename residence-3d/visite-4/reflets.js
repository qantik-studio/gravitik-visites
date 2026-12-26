// Reflets : sondes par pièce, nappe du sol (vraie réflexion, floue selon la matière et la distance), miroirs et vitres exacts.
// Règle : ne se calcule que ce qui se voit, un peu par image, jamais un reflet dans un reflet.
import * as THREE from 'three'
import { matierePasse, cible } from './passe.js'

// ---------------------------------------------------------------- sondes : la pièce éclairée, photographiée dans six directions puis floutée par degrés
const FLOU = /* glsl */`
varying vec2 vUv; uniform samplerCube brut; uniform int face; uniform float rug, taille, part;
vec3 vers(vec2 s) { return face == 0 ? vec3(1., -s.y, -s.x) : face == 1 ? vec3(-1., -s.y, s.x) : face == 2 ? vec3(s.x, 1., s.y) : face == 3 ? vec3(s.x, -1., -s.y) : face == 4 ? vec3(s.x, -s.y, 1.) : vec3(-s.x, -s.y, -1.); }
float miroir2(uint b) { b = (b << 16u) | (b >> 16u); b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u); b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u); b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u); b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u); return float(b) * 2.3283064365386963e-10; }
void main() {
  vec3 N = normalize(vers(vUv * 2. - 1.)); if (rug < .01) { gl_FragColor = vec4(textureLod(brut, N, 0.).rgb, part); return; }
  vec3 T = normalize(cross(abs(N.y) < .99 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), N)), B = cross(N, T), c = vec3(0.); float a = rug * rug, s = 0.;
  for (int i = 0; i < NB; i++) {
    float u = (float(i) + .5) / float(NB), p = 6.2831853 * miroir2(uint(i)), ct = sqrt((1. - u) / (1. + (a * a - 1.) * u)), st = sqrt(1. - ct * ct); vec3 H = (T * cos(p) + B * sin(p)) * st + N * ct, L = 2. * ct * H - N; float nl = dot(N, L); if (nl <= 0.) continue;
    float q = ct * ct * (a * a - 1.) + 1., pdf = a * a / (3.14159265 * q * q) * .25; c += textureLod(brut, L, max(0., .5 * log2(6. * taille * taille / (12.5663706 * float(NB) * pdf)) + 1.)).rgb * nl; s += nl;
  }
  gl_FragColor = vec4(c / max(s, 1e-4), part);
}`
const REGARDS = [[1, 0, 0, 0, 1, 0], [-1, 0, 0, 0, 1, 0], [0, 1, 0, 0, 0, -1], [0, -1, 0, 0, 0, 1], [0, 0, 1, 0, 1, 0], [0, 0, -1, 0, 1, 0]]
export class Sondes {
  constructor({ rendu, passe, plan, taille, finesse = 48 }) {
    const n = taille, E = Math.log2(n) - 2, o = { type: THREE.HalfFloatType }; Object.assign(this, { rendu, passe, n, E, z: -1, etape: 0, pieces: plan.pieces.slice(0, 4) })
    this.brut = new THREE.WebGLCubeRenderTarget(n, { ...o, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    this.cubes = this.pieces.map(() => { const c = new THREE.WebGLCubeRenderTarget(n, { ...o, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter }); c.texture.mipmaps = Array.from({ length: E }, () => ({})); return c })
    this.m = matierePasse(FLOU, { brut: { value: this.brut.texture }, face: { value: 0 }, rug: { value: 0 }, taille: { value: n }, part: { value: 1 } }, { defines: { NB: finesse }, transparent: true, blending: THREE.NormalBlending })
    this.cams = REGARDS.map(r => { const c = new THREE.PerspectiveCamera(-90, 1, .05, 60); c.up.set(r[3], r[4], r[5]); c.lookAt(r[0], r[1], r[2]); return c }); this.reste = this.pieces.map(() => 1)
  }
  // la lumière a changé : chaque sonde se refait en trois fois, fondue dans l'ancienne
  salir() { for (let i = 0; i < this.reste.length; i++) this.reste[i] = Math.max(this.reste[i], this.neuves ? 3 : 1) }
  get sales() { return this.z >= 0 || this.reste.some(r => r > 0) }
  // une étape par image : une face photographiée, ou une face floutée. dessiner(camera, cible, piece) est donné par le rendu.
  avancer(n, ici, dessiner) {
    let fait = 0
    while (n-- > 0) {
      if (this.z < 0) { this.z = this.reste[ici] > 0 ? ici : this.reste.findIndex(r => r > 0); if (this.z < 0) break; this.etape = 0 }
      const z = this.z, f = this.etape % 6; fait++
      if (this.etape < 6) { const c = this.cams[f]; c.position.fromArray(this.pieces[z].sonde); c.updateMatrixWorld(true); this.brut.texture.generateMipmaps = f === 5; this.rendu.setRenderTarget(this.brut, f); dessiner(c, z) }
      else { const u = this.m.uniforms, c = this.cubes[z]; u.face.value = f; u.part.value = [1, 1, .6, .5][this.reste[z]] ?? 1; for (let e = 0; e < this.E; e++) { c.viewport.set(0, 0, this.n >> e, this.n >> e); u.rug.value = e / (this.E - 1); this.passe.dessiner(this.m, c, f, e) } }
      if (++this.etape === 12) { this.reste[z] = Math.max(0, this.reste[z] - 1); this.z = -1 }
    }
    return fait
  }
  brancher(u) { for (let i = 0; i < 4; i++) u['sonde' + i].value = (this.cubes[i] ?? this.cubes[0]).texture; u.etages.value = this.E - 1 }
  octets() { return this.n ** 2 * 6 * 8 * (4 / 3) * (this.cubes.length + 1) + this.n ** 2 * 4 }
  fermer() { this.brut.dispose(); this.cubes.forEach(c => c.dispose()); this.m.dispose() }
}

// ---------------------------------------------------------------- caméra vue dans un miroir plan (l'image sort retournée de gauche à droite)
const RETOURNE = new THREE.Matrix4().makeScale(-1, 1, 1)
export class CameraMiroir extends THREE.PerspectiveCamera {
  constructor() { super(); this.matrixAutoUpdate = this.matrixWorldAutoUpdate = false; this.M = new THREE.Matrix4(); this.vue = new THREE.Matrix4(); this.p = new THREE.Plane(); this.k = new THREE.Vector4(); this.q = new THREE.Vector4() }
  placer(cam, n, o, marge = 0) {
    const d = -n.dot(o); this.M.set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, -2 * n.x * d, -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, -2 * n.y * d, -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, -2 * n.z * d, 0, 0, 0, 1)
    this.matrixWorld.multiplyMatrices(this.M, cam.matrixWorld).multiply(RETOURNE); this.matrixWorldInverse.copy(this.matrixWorld).invert(); this.vue.multiplyMatrices(cam.projectionMatrix, this.matrixWorldInverse)
    this.projectionMatrixInverse.copy(cam.projectionMatrixInverse)      // celle d'avant la coupe : elle sert à retrouver les rayons
    this.p.set(n, d - marge).applyMatrix4(this.matrixWorldInverse); const P = this.projectionMatrix.copy(cam.projectionMatrix).elements, k = this.k.set(this.p.normal.x, this.p.normal.y, this.p.normal.z, this.p.constant), q = this.q      // rien de ce qui est derrière le miroir
    q.set((Math.sign(k.x) + P[8]) / P[0], (Math.sign(k.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); k.multiplyScalar(2 / k.dot(q)); P[2] = k.x; P[6] = k.y; P[10] = k.z + 1; P[14] = k.w; return this
  }
}

// ---------------------------------------------------------------- nappe du sol
const NAPPE = /* glsl */`      // pour chaque point du sol : 16 rayons répartis comme la matière les disperse, chacun lu dans une image déjà réduite à sa taille
varying vec2 vUv; uniform sampler2D net; uniform mat4 rayon, vue; uniform vec3 oeil, bMin[4], bMax[4]; uniform vec2 taille; uniform float hSol, rug[4];
vec2 place(vec3 p) { vec4 q = vue * vec4(p, 1.); return q.xy / q.w * .5 + .5; }
void main() {
  vec4 q = rayon * vec4(vUv * 2. - 1., 1., 1.); vec3 d = normalize(q.xyz / q.w - oeil); if (d.y < .002) { gl_FragColor = textureLod(net, vUv, 1.); return; }
  vec3 P = oeil + d * (hSol - oeil.y) / d.y; float r = rug[0]; for (int i = 1; i < 4; i++) if (P.x > bMin[i].x && P.x < bMax[i].x && P.z > bMin[i].z && P.z < bMax[i].z) r = rug[i];
  float al = r * r, h = min(textureLod(net, vUv, 0.).a, textureLod(net, vUv, 2.).a), l = min(h / max(d.y, .03), 9.);
  vec3 Q = P + d * l, t = normalize(cross(d, vec3(0., 1., 0.))), e = cross(t, d); vec2 o = place(Q), a = (place(Q + e * l * al * .2) - o) * 10., b = (place(Q + t * l * al * .2 * max(d.y, .05)) - o) * 10.; float aire = abs(a.x * b.y - a.y * b.x) * taille.x * taille.y * 3.14159265 / 16.;
  vec4 c = vec4(0.); float g = 2.39996323;
  for (int i = 0; i < 16; i++) { float u = (float(i) + .5) / 17., s = sqrt(u / (1. - u)), k = 1. + s * s, f = float(i) * g; vec4 v = textureLod(net, clamp(vUv + (a * sin(f) + b * cos(f)) * s, .002, .998), clamp(.5 * log2(aire * k * k + 1e-6) + .7, 0., 6.)); c += vec4(min(v.rgb, vec3(24.)), v.a); }
  gl_FragColor = vec4(c.rgb / 16., h);
}`
export class Nappe {
  constructor({ rendu, passe, u, ech = 4 }) {
    Object.assign(this, { rendu, passe, u, ech, cam: new CameraMiroir(), haut: new THREE.Vector3(0, 1, 0), o: new THREE.Vector3(), l: 0, h: 0 })
    this.m = matierePasse(NAPPE, { net: { value: null }, rayon: { value: new THREE.Matrix4() }, vue: { value: this.cam.vue }, oeil: { value: new THREE.Vector3() }, bMin: u.bMin, bMax: u.bMax, taille: { value: new THREE.Vector2() }, hSol: u.hSol, rug: { value: new Float32Array([.33, .33, .33, .6]) } })
  }
  taille(l, h) {
    l = Math.max(64, Math.round(l)); h = Math.max(64, Math.round(h)); if (l === this.l && h === this.h) return; this.l = l; this.h = h; this.net?.dispose(); this.flou?.dispose()
    this.net = cible(l, h, { depthBuffer: true, samples: this.ech, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.flou = cible(l, h); this.m.uniforms.net.value = this.net.texture; this.m.uniforms.taille.value.set(l, h); this.u.tSol.value = this.flou.texture
  }
  dessiner(cam, scene) {      // la scène est déjà en version légère, sols cachés
    const c = this.cam.placer(cam, this.haut, this.o.set(0, this.u.hSol.value, 0), .001), m = this.m.uniforms; this.u.dessous.value = 1; this.u.coupe.value.set(0, 1, 0, -this.u.hSol.value); this.rendu.setRenderTarget(this.net); this.rendu.clear(); this.rendu.render(scene, c); this.u.dessous.value = 0; this.u.coupe.value.set(0, 0, 0, 1)
    m.rayon.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse); m.oeil.value.setFromMatrixPosition(c.matrixWorld); this.passe.dessiner(this.m, this.flou); this.u.vueSol.value.copy(c.vue)
  }
  octets() { return this.l * this.h * 8 * (4 / 3 + 1 + (this.ech ? this.ech * 1.5 : .5)) }
  liberer() { this.net?.dispose(); this.flou?.dispose(); this.l = this.h = 0 }
  fermer() { this.liberer(); this.m.dispose() }
}

// ---------------------------------------------------------------- miroirs et vitres : une image exacte chacun, seulement s'ils se voient
export class Plans {
  constructor({ rendu, objets, u, ech = 4, nombre = 2, hdr = true }) {
    const gl = rendu.getContext(); Object.assign(this, { rendu, gl, u, ech, hdr, places: [], tenus: new Array(nombre).fill(null), vitres: 0, l: 0, h: 0, frustum: new THREE.Frustum(), mat: new THREE.Matrix4(), oeil: new THREE.Vector3(), v: new THREE.Vector3() })
    this.liste = objets.filter(o => o.miroir || o.grande).map(o => {
      const n = new THREE.Vector3(), p = new THREE.Vector3(), s = o.boite.getSize(new THREE.Vector3()), dim = [s.x, s.y, s.z].sort((a, b) => b - a)
      const r = { o, n, p, no: new THREE.Vector3(), aire: dim[0] * dim[1], cam: new CameraMiroir(), poids: 0, connu: false, montre: false, vu: 2, question: null, libre: null }; this.situer(r)
      o.maille.onBeforeRender = (_, __, cam) => { if (!cam.isPrincipale || r.question) return; r.question = r.libre ??= gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, r.question); r.pose = true }      // la carte graphique dit elle-même si la glace est cachée
      o.maille.onAfterRender = (_, __, cam) => { if (cam.isPrincipale && r.pose) { gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE); r.pose = false } }
      return r
    })
  }
  situer(r) { const m = r.o.maille, g = m.geometry.attributes; r.n.fromBufferAttribute(g.normal, 0).transformDirection(m.matrixWorld); r.p.fromBufferAttribute(g.position, 0).applyMatrix4(m.matrixWorld) }      // une porte vitrée bouge
  taille(l, h) { l = Math.max(64, Math.round(l)); h = Math.max(64, Math.round(h)); if (l === this.l && h === this.h) return; this.l = l; this.h = h; this.places.forEach(c => c.dispose()); this.places = [] }
  // choisit ce qui se voit vraiment : dans le champ, du bon côté, pas caché ; les plus grands d'abord. vitres : force des reflets exacts à cette heure (0 à 1).
  // Une glace garde sa place tant qu'elle se voit ; si une autre la mérite plus, l'une s'efface puis l'autre apparaît, en un quart de seconde chacune.
  choisir(cam, vitres, dt = 1) {
    const gl = this.gl, T = this.tenus; this.vitres = vitres; this.mat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.mat); this.oeil.setFromMatrixPosition(cam.matrixWorld); const choix = this.choix ??= []; choix.length = 0
    for (const r of this.liste) {
      if (r.question && !r.pose && gl.getQueryParameter(r.question, gl.QUERY_RESULT_AVAILABLE)) { r.vu = gl.getQueryParameter(r.question, gl.QUERY_RESULT) ? 3 : Math.max(0, r.vu - 1); r.question = null }
      const d = this.v.copy(this.oeil).sub(r.p).dot(r.n); r.no.copy(r.n); if (r.o.vitre && d < 0) r.no.negate(); r.actif = (r.o.miroir || vitres > 0) && (r.o.vitre || d > .01) && this.frustum.intersectsBox(r.o.boite); if (!r.actif) r.vu = 3
      r.montre = r.actif && r.vu > 0; if (r.montre) { r.note = r.aire / (.2 + this.v.length() ** 2) * (r.o.miroir ? 4 : 1) * (T.includes(r) ? 1.5 : 1); choix.push(r) } else r.connu = false; r.o.plan1.plan.value = 0; r.avec = null
    }
    choix.sort((a, b) => b.note - a.note); let k = 0
    for (let i = 0; i < choix.length; i++) { const r = choix[i]; for (let j = 0; j < k && !r.avec; j++) { const q = choix[j]; if (q.n.dot(r.n) > .999 && Math.abs(q.v2 - r.p.dot(q.n)) < .12) r.avec = q } if (!r.avec) { r.v2 = r.p.dot(r.n); choix[k++] = r } }      // deux vitres presque dans le même plan partagent leur reflet
    choix.length = k
    for (let i = 0; i < T.length; i++) { const r = T[i]; if (!r) continue; const rang = choix.indexOf(r), garde = rang >= 0 && rang < T.length; r.poids = garde ? Math.min(1, r.poids + dt / .25) : Math.max(0, r.poids - dt / .25); if (rang < 0 || r.poids <= 0) { r.poids = 0; T[i] = null } }
    for (let c = 0; c < choix.length; c++) { const r = choix[c]; if (c < T.length && !T.includes(r)) { let i = T.indexOf(null); if (i < 0 && r.o.miroir) { i = T.findIndex(q => q.o.vitre); if (i >= 0) T[i].poids = 0 } if (i >= 0) { T[i] = r; r.poids = r.o.miroir || !r.connu ? 1 : 0 } } }      // déjà à l'écran sans son image : elle arrive en fondu ; tout juste entrée dans le champ : tout de suite
    for (const r of choix) r.connu = true; return T
  }
  dessiner(r, i, cam, scene) {
    const c = r.cam.placer(cam, r.no, r.p, .002), t = this.places[i] ??= cible(this.l, this.h, { depthBuffer: true, samples: this.ech, ...(this.hdr ? {} : { type: THREE.UnsignedByteType }) }), k = this.u.coupe.value; k.set(r.no.x, r.no.y, r.no.z, -r.no.dot(r.p)); this.rendu.setRenderTarget(t); this.rendu.clear(); this.rendu.render(scene, c); k.set(0, 0, 0, 1)
    r.t = t.texture
  }
  montrer() { for (const r of this.liste) { const q = r.avec ?? r; if (!r.montre || !this.tenus.includes(q)) continue; const u = r.o.plan1; u.tPlan.value = q.t; u.vuePlan.value.copy(q.cam.vue); u.plan.value = r.o.miroir ? 1 : q.poids * q.poids * (3 - 2 * q.poids) * this.vitres } }
  octets() { return this.places.filter(Boolean).length * this.l * this.h * (this.hdr ? 8 : 4) * (1 + this.ech * (this.hdr ? 1.5 : 2)) }
  fermer() { this.places.forEach(c => c.dispose()); for (const r of this.liste) { r.o.plan1.plan.value = 0; if (r.libre) this.gl.deleteQuery(r.libre); r.o.maille.onBeforeRender = r.o.maille.onAfterRender = () => {} } }
}
