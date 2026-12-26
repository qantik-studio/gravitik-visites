// Lumière : une seule carte par atlas, somme pondérée des cartes cuites, refaite par la carte graphique seulement quand un réglage change.
// Une seconde carte garde la direction d'où vient la lumière (vers la lampe, vers la baie) : c'est elle qui rend le relief des matières visible.
// Mémoire : les sources sont rangées par quatre (une clarté par canal, pleine taille) avec leur couleur à part, en 512 pixels.
import * as THREE from 'three'
import { matierePasse, image, monter, souffler, texture, cible, unie, vers } from './passe.js'

// Heure : 0 jour, 1 soir, 2 nuit. Part de chaque source naturelle, teinte comprise.
const HEURE = [0, .5, 1, 1.35, 1.7, 2]
const NATUREL = {
  soleil: [[1, 1, 1], [.86, .69, .46], [.60, .335, .125], [.10, .035, .01], [0, 0, 0], [0, 0, 0]],
  rebond: [[1, 1, 1], [.86, .71, .48], [.52, .315, .14], [.09, .035, .012], [0, 0, 0], [0, 0, 0]],
  ciel: [[1, 1, 1], [.61, .61, .61], [.222, .216, .242], [.060, .065, .098], [.014, .018, .034], [0, 0, 0]],
  lune: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [.022, .022, .022], [.10, .10, .10], [.18, .18, .18]],      // une lampe allumée l'efface, comme en vrai
  dehorsJour: [[1, 1, 1], [.70, .60, .50], [.33, .235, .19], [.062, .058, .085], [.010, .013, .026], [0, 0, 0]],
  dehorsNuit: [[0, 0, 0], [0, 0, 0], [.02, .02, .02], [.28, .28, .28], [.62, .62, .62], [.76, .76, .76]]
}
export function naturel(nom, h, sortie) {
  let i = 0; while (i < HEURE.length - 2 && h > HEURE[i + 1]) i++
  const t = Math.min(1, Math.max(0, (h - HEURE[i]) / (HEURE[i + 1] - HEURE[i]))), a = NATUREL[nom][i], b = NATUREL[nom][i + 1]
  return sortie.setRGB(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
}
const LUM = c => .2126 * c.r + .7152 * c.g + .0722 * c.b, SOLEIL = new THREE.Vector3(-.5087, .6947, .5087), NF = 8
const ORIGINE = new THREE.Vector3(15.7, 7.5, -4.4)      // les positions sont rangées autour de ce point, pour tenir au millimètre en demi-flottant

const LIRE = /* glsl */`
varying vec2 vUv; uniform sampler2D clarte, teinteA, teinteB; uniform vec3 poids[4];
vec3 teinte(vec2 c) { return 3. * vec3(c, max(0., 1. - c.x - c.y)); }`
const SOMME = LIRE + /* glsl */`
void main() {
  vec4 l = pow(texture2D(clarte, vUv), vec4(2.2)), a = texture2D(teinteA, vUv), b = texture2D(teinteB, vUv);
  gl_FragColor = vec4(teinte(a.rg) * poids[0] * l.r + teinte(a.ba) * poids[1] * l.g + teinte(b.rg) * poids[2] * l.b + teinte(b.ba) * poids[3] * l.a, 1.);
}`
const RANGER = /* glsl */`      // une carte cuite -> sa clarté dans un canal, ou sa couleur dans deux
varying vec2 vUv; uniform sampler2D carte; uniform vec4 canal; uniform float couleur, pas;
vec3 lu(vec2 u) { return pow(texture2D(carte, u).rgb, vec3(2.2)); }
void main() {
  if (couleur < .5) { vec3 c = lu(vUv); gl_FragColor = canal * pow((c.r + c.g + c.b) / 3., 1. / 2.2); return; }
  vec3 c = lu(vUv + vec2(-pas)) + lu(vUv + vec2(pas)) + lu(vUv + vec2(pas, -pas)) + lu(vUv + vec2(-pas, pas)); float s = c.r + c.g + c.b; vec2 k = s > 1e-5 ? c.rg / s : vec2(1. / 3.);
  gl_FragColor = canal * vec4(k, k);
}`
const DIRECTION = LIRE + /* glsl */`
uniform sampler2D posA, norA; uniform vec4 pts[16]; uniform vec3 fenA[${NF}], fenB[${NF}], bMin[4], bMax[4]; uniform float fenP[${NF}], sol;
vec3 baie(vec3 p, float piece, bool bas) {      // d'où vient le ciel : les fenêtres de la pièce, selon leur taille et leur distance
  vec3 s = vec3(0.);
  for (int i = 0; i < ${NF}; i++) {
    if (fenP[i] != piece) continue;
    vec3 a = fenA[i], b = fenB[i], q = mix(clamp(p, a, b), .5 * (a + b), .5); if (bas) q.y = sol;
    vec3 d = q - p, t = b - a; float r = dot(d, d) + .1; s += d / (r * sqrt(r)) * (t.x * t.y + t.y * t.z + t.x * t.z);
  }
  return s;
}
vec3 cote(int i, vec3 p, vec3 n, float piece) {
  vec3 s = vec3(0.); float g = pts[i * 4].w;
  if (g == -1.) s = pts[i * 4].xyz;
  else if (g <= -2.) { s = baie(p, piece, g == -3.); if (dot(s, s) < 1e-8) s = piece == 3. ? vec3(0., .8, .6) : n; }
  else for (int k = 0; k < 4; k++) { vec4 q = pts[i * 4 + k]; if (q.w > 0.) { vec3 d = q.xyz - p; float r = dot(d, d) + .02; s += d / (r * sqrt(r)) * max(dot(d, n), .02) * q.w; } }
  s = normalize(s + 1e-9); return normalize(mix(n, s, smoothstep(-.05, .2, dot(s, n))));      // surface qui tourne le dos à la lampe : elle ne reçoit que des rebonds, sans direction nette
}
void main() {
  vec4 pa = texture2D(posA, vUv); if (pa.w < .5) { gl_FragColor = vec4(0.); return; }
  vec3 p = pa.xyz, n = normalize(texture2D(norA, vUv).xyz * 2. - 1.), q = p + n * .06; float piece = -1.;
  for (int i = 0; i < 4; i++) if (all(greaterThan(q, bMin[i])) && all(lessThan(q, bMax[i]))) piece = float(i);
  vec4 l = pow(texture2D(clarte, vUv), vec4(2.2)) * vec4(poids[0].x, poids[1].x, poids[2].x, poids[3].x), s = vec4(0.);
  for (int i = 0; i < 4; i++) if (l[i] > 0.) s += vec4(cote(i, p, n, piece), 1.) * l[i];
  gl_FragColor = s;
}`
export class Lumiere {
  constructor({ rendu, passe, plan, base, petit, lieu }) {
    Object.assign(this, { rendu, passe, plan, base, petit, lieu, h: 0, hCible: 0, hDuree: 1, hDepart: 0, hTemps: 0, bouge: true, tour: 0, fini: false })
    this.atlas = new Map(); this.liste = []; this.v = new THREE.Vector3(); this.c = new THREE.Color(); this.sombre = new THREE.Color(1, .80, .56)
    const rang = l => l.genre === 'lampe' ? 1 : 0
    this.sources = [...plan.lumieres].sort((a, b) => rang(a) - rang(b)).map((l, i) => {
      const s = { ...l, i, lampe: l.genre === 'lampe', cartes: l.cartes ?? {}, ici: {}, eclat: new THREE.Color(0, 0, 0), elan: new THREE.Color(0, 0, 0), but: new THREE.Color(0, 0, 0), etat: { allumee: false, intensite: 1, teinte: 'chaude' }, moyenne: [0, 0, 0, 0], pts: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) }, p = l.pos ?? [0, 0, 0]
      if (s.lampe) (l.points ?? [p]).slice(0, 4).forEach((q, k) => s.pts[k].set(q[0], q[1], q[2], 1)); else if (l.id === 'soleil') s.pts[0].set(SOLEIL.x, SOLEIL.y, SOLEIL.z, -1); else s.pts[0].w = l.id === 'rebond' ? -3 : -2
      return s
    })
    const v3 = n => Array.from({ length: n }, () => new THREE.Vector3()), v4 = n => Array.from({ length: n }, () => new THREE.Vector4()), u = () => ({ clarte: { value: null }, teinteA: { value: null }, teinteB: { value: null }, poids: { value: v3(4) } }), ajoute = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }
    this.mSomme = matierePasse(SOMME, u(), ajoute); this.mRanger = matierePasse(RANGER, { carte: { value: null }, canal: { value: new THREE.Vector4() }, couleur: { value: 0 }, pas: { value: 0 } }, ajoute)
    this.mDir = matierePasse(DIRECTION, { ...u(), posA: { value: null }, norA: { value: null }, pts: { value: v4(16) }, fenA: { value: v3(NF) }, fenB: { value: v3(NF) }, fenP: { value: new Float32Array(NF).fill(-9) }, bMin: { value: v3(4) }, bMax: { value: v3(4) }, sol: { value: (plan.sol_y ?? 6.115) - ORIGINE.y } }, ajoute)
    plan.pieces.slice(0, 4).forEach((p, i) => { this.mDir.uniforms.bMin.value[i].fromArray(p.boite[0]).sub(ORIGINE); this.mDir.uniforms.bMax.value[i].fromArray(p.boite[1]).sub(ORIGINE) })
  }
  source(id) { return this.sources.find(s => s.id === id) }

  // ---- positions et normales de chaque point de l'atlas, dessinées une fois à partir de la géométrie
  async deplier(scene, objets, autour = f => f(), connu = null) {      // connu : un jeu déjà déplié, même géométrie
    const g = this.rendu, cam = new THREE.Camera(); cam.matrixWorldAutoUpdate = false
    const faire = sortie => new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { decal: { value: new THREE.Vector2() }, origine: { value: ORIGINE } }, vertexShader: `attribute vec2 uv1; uniform vec2 decal; uniform vec3 origine; varying vec3 vP, vN; void main() { vP = (modelMatrix * vec4(position, 1.)).xyz - origine; vN = mat3(modelMatrix) * normal; gl_Position = vec4(uv1 * 2. - 1. + decal, 0., 1.); }`, fragmentShader: `varying vec3 vP, vN; void main() { gl_FragColor = ${sortie}; }` }), mats = [faire('vec4(vP, 1.)'), faire('vec4(normalize(vN) * .5 + .5, 1.)')]
    for (const a of this.liste) {
      const t = Math.min(1024, Math.max(256, a.t / 2)), net = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; a.pos?.dispose(); a.nor?.dispose(); a.pos = cible(t, t, net); a.nor = cible(t, t, { type: THREE.UnsignedByteType, ...net })
      const lot = objets.filter(o => o.atlas === a.id && o.maille.geometry.attributes.uv1); cam.layers.set(20)
      for (const [k, c] of [a.pos, a.nor].entries()) { autour(() => {
        lot.forEach(o => { o.maille.layers.enable(20); o.maille.frustumCulled = false }); scene.overrideMaterial = mats[k]; g.setRenderTarget(c); g.setClearColor(0, 0); g.clear()
        for (const [x, y] of [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0], [0, 1], [0, -1], [0, 0]]) { mats[k].uniforms.decal.value.set(x * 2.4 / t, y * 2.4 / t); g.render(scene, cam) }      // débord de quelques points autour de chaque morceau
        scene.overrideMaterial = null; lot.forEach(o => { o.maille.layers.disable(20); o.maille.frustumCulled = true }); g.setRenderTarget(null)
      }); await souffler() }
      a.zone = connu?.atlas.get(a.id)?.zone ?? null; if (!a.zone) this.releve(a); a.fait = null
    }
    for (const s of this.sources) this.moyenner(s); mats.forEach(m => m.dispose())
  }
  // à quelle pièce appartient chaque zone de l'atlas (64 x 64 mesures) : sert à estimer la clarté de chaque pièce
  releve(a) {
    const n = 64, c = cible(n, n, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), m = matierePasse('varying vec2 vUv; uniform sampler2D a; void main() { gl_FragColor = texture2D(a, vUv); }', { a: { value: a.pos.texture } }), b = new Float32Array(n * n * 4), gl = this.rendu.getContext()
    this.passe.dessiner(m, c); gl.readPixels(0, 0, n, n, gl.RGBA, gl.FLOAT, b); this.rendu.setRenderTarget(null); c.dispose(); m.dispose()      // lecture en flottants : la seule que tous les navigateurs acceptent
    a.zone = new Int8Array(n * n).fill(-1)
    for (let i = 0; i < n * n; i++) { if (b[i * 4 + 3] < .5) continue; const p = [b[i * 4] + ORIGINE.x, b[i * 4 + 1] + ORIGINE.y, b[i * 4 + 2] + ORIGINE.z]; a.zone[i] = this.plan.pieces.findIndex(q => p.every((x, k) => x > q.boite[0][k] - .03 && x < q.boite[1][k] + .03)) }
  }
  moyenner(s) {
    const S = [0, 0, 0, 0], N = [0, 0, 0, 0]
    for (const a of this.liste) { if (!a.zone) continue; const v = s.vignettes?.[a.id], max = s.cartes[a.id]?.max ?? 0; for (let i = 0; i < 4096; i++) { const z = a.zone[i]; if (z < 0 || z > 3) continue; N[z]++; if (v) S[z] += (.2126 * (v[i * 4] / 255) ** 2.2 + .7152 * (v[i * 4 + 1] / 255) ** 2.2 + .0722 * (v[i * 4 + 2] / 255) ** 2.2) * max } }
    for (let z = 0; z < 4; z++) s.moyenne[z] = N[z] ? S[z] / N[z] : 0
  }

  // ---- lecture des cartes d'une source : décodées hors du fil principal, rangées dans leur paquet, puis rendues
  async charger(ids, surUne = () => {}) {
    for (const s of ids.map(i => this.source(i)).filter(s => s && !s.charge && !s.cours)) {
      s.cours = true; s.vignettes = {}
      for (const [k, c] of Object.entries(s.cartes)) {
        const id = +k, im = await image(this.base + (this.petit ? c.f.replace(/([^/]+)$/, 'petit/$1') : c.f)); if (this.fini) return im.close?.()
        const a = this.atlas.get(id) ?? this.creer(id, im.width), v = this.toile ??= Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = v.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, 64, 64); s.vignettes[id] = x.getImageData(0, 0, 64, 64).data
        const t = await monter(this.rendu, im); if (this.fini) return t.dispose(); this.ranger(a, s, t); s.ici[id] = true; surUne()
      }
      s.charge = true; s.cours = false; this.moyenner(s); if (LUM(s.eclat) + LUM(this.but(s)) > 0) this.bouge = true      // une source éteinte arrive sans rien faire recalculer
    }
  }
  creer(id, t) {
    const o = { type: THREE.UnsignedByteType }, k = Math.min(t, 512), a = { id, t, lum: cible(t, t), dir: cible(Math.max(128, t / 2), Math.max(128, t / 2)), lots: [], fait: null, propre: false, dirPropre: false }, g = this.rendu
    for (let i = 0; i < this.sources.length; i += 4) { const l = { sources: this.sources.slice(i, i + 4), c: cible(t, t, o), a: cible(k, k, o), b: cible(k, k, o) }; for (const r of [l.c, l.a, l.b]) { g.setRenderTarget(r); g.setClearColor(0, 0); g.clear() } a.lots.push(l) }
    this.atlas.set(id, a); this.liste.push(a); this.liste.sort((x, y) => x.id - y.id); return a
  }
  ranger(a, s, t) {
    const l = a.lots[s.i >> 2], k = s.i & 3, u = this.mRanger.uniforms; u.carte.value = t; u.couleur.value = 0; u.canal.value.set(+(k === 0), +(k === 1), +(k === 2), +(k === 3)); this.passe.dessiner(this.mRanger, l.c)
    u.couleur.value = 1; u.pas.value = 1 / a.t; u.canal.value.set(+!(k & 1), +!(k & 1), k & 1, k & 1); this.passe.dessiner(this.mRanger, k < 2 ? l.a : l.b); t.dispose(); this.rendu.setRenderTarget(null)
  }

  // ---- réglages
  lampe(id, r) { const s = this.source(id); if (!s) return; for (const k in r) if (r[k] !== undefined) s.etat[k] = r[k]; this.bouge = true }
  heure(h, duree = 0) { this.hCible = Math.min(2, Math.max(0, h)); this.hDuree = duree; this.hDepart = this.h; this.hTemps = 0; if (duree <= 0) this.h = this.hCible; this.bouge = true }
  but(s) {      // poids voulu : lampe = teinte x intensité ressentie, un peu plus chaude quand on la baisse ; jour et nuit selon l'heure
    if (!s.lampe) return naturel(s.id, this.h, s.but).multiplyScalar(s.force ?? 1)
    const { allumee, intensite: i, teinte } = s.etat, t = teinte === 'neutre' ? s.teinte_neutre ?? [1, .87, .74] : s.teinte ?? [1, .7, .42], k = allumee ? i ** 2 * (s.force ?? 1) : 0, q = 1 - Math.sqrt(Math.max(0, i)), c = this.sombre
    return s.but.setRGB(t[0] * k * (1 + (c.r - 1) * q), t[1] * k * (1 + (c.g - 1) * q), t[2] * k * (1 + (c.b - 1) * q))
  }
  avancer(dt) {      // fondu doux des lampes et de l'heure ; renvoie vrai tant que quelque chose change
    if (this.h !== this.hCible) { this.hTemps += dt; const t = Math.min(1, this.hTemps / Math.max(.01, this.hDuree)); this.h = t >= 1 ? this.hCible : this.hDepart + (this.hCible - this.hDepart) * t * t * (3 - 2 * t); this.bouge = true }
    if (!this.bouge) return false; let v = this.h !== this.hCible
    for (const s of this.sources) {
      const b = this.but(s), p = s.eclat; if (!s.lampe) { p.copy(b); continue }
      const d = s.etat.allumee ? .13 : .1, q = s.elan, e = dt > 0 ? 1 - Math.exp(-dt / d) : 1, f = Math.max(.002, .004 * Math.max(b.r, p.r)); q.lerp(b, e); p.lerp(q, e); if (Math.abs(p.r - b.r) + Math.abs(p.g - b.g) + Math.abs(p.b - b.b) < f && Math.abs(q.r - b.r) < f) { p.copy(b); q.copy(b) } else v = true      // en deux temps : la lampe part doucement, sans claquer
    }
    this.bouge = v; return true
  }
  figer() { this.h = this.hCible; for (const s of this.sources) s.elan.copy(s.eclat.copy(this.but(s))); this.bouge = false }
  clarte(z) { let c = 0; for (const s of this.sources) c += LUM(s.eclat) * s.moyenne[z]; return c }

  // ---- la somme. Fondu d'une lampe : on n'ajoute que la différence de son paquet ; puis une somme propre pour finir. budget : nombre de paquets par image (un atlas à la fois).
  sommer(budget = 99) {
    let n = 0; for (let q = 0; q < this.liste.length && n < budget; q++) n += this.majAtlas(this.liste[this.tour = (this.tour + 1) % this.liste.length]); return n
  }
  poidsDe(s, a, v) { return s.ici[a.id] ? v.set(s.eclat.r, s.eclat.g, s.eclat.b).multiplyScalar(s.cartes[a.id].max) : v.set(0, 0, 0) }
  majAtlas(a) {
    const v = this.v, S = this.sources, neuf = !a.fait; a.fait ??= S.map(() => new THREE.Vector3()); let n = 0, change = 0, actifs = 0
    for (const l of a.lots) { l.change = false; l.actif = false; for (const s of l.sources) { this.poidsDe(s, a, v); if (v.x + v.y + v.z > 0) l.actif = true; if (!v.equals(a.fait[s.i])) l.change = true } change += l.change; actifs += l.actif }
    if (!change && a.propre && !neuf) { if (!a.dirPropre && a.pos) { this.direction(a); return 1 } return 0 }
    const parDifference = change && !neuf && a.pas < 40 && change < actifs, u = this.mSomme.uniforms, g = this.rendu
    if (!parDifference) { g.setRenderTarget(a.lum); g.setClearColor(0, 0); g.clear() }
    for (const l of a.lots) {
      if (parDifference ? !l.change : !l.actif) continue; u.clarte.value = l.c.texture; u.teinteA.value = l.a.texture; u.teinteB.value = l.b.texture
      for (let k = 0; k < 4; k++) { const s = l.sources[k], p = u.poids.value[k]; if (!s) { p.set(0, 0, 0); continue } this.poidsDe(s, a, p); if (parDifference) p.sub(a.fait[s.i]) }
      this.passe.dessiner(this.mSomme, a.lum); n++
    }
    for (const s of S) this.poidsDe(s, a, a.fait[s.i]); a.propre = !parDifference; a.pas = parDifference ? a.pas + 1 : 0; a.dirPropre = false; a.vieux = (a.vieux ?? 0) + 1; if (a.pos && (a.vieux > 5 || neuf)) this.direction(a); if (a.id === this.sols?.atlas) this.dessus(a)
    return n + .5
  }
  direction(a) {
    const u = this.mDir.uniforms, g = this.rendu; u.posA.value = a.pos.texture; u.norA.value = a.nor.texture; g.setRenderTarget(a.dir); g.setClearColor(0, 0); g.clear()
    for (const l of a.lots) {
      if (!l.actif) continue; u.clarte.value = l.c.texture
      for (let k = 0; k < 4; k++) { const s = l.sources[k]; u.poids.value[k].setScalar(s && s.ici[a.id] ? LUM(s.eclat) * s.cartes[a.id].max : 0); for (let q = 0; q < 4; q++) { const w = u.pts.value[k * 4 + q]; if (s) { w.copy(s.pts[q]); if (w.w > 0) { w.x -= ORIGINE.x; w.y -= ORIGINE.y; w.z -= ORIGINE.z } } else w.set(0, 0, 0, 0) } }
      this.passe.dessiner(this.mDir, a.dir)
    }
    a.dirPropre = a.propre; a.vieux = 0
  }

  // ---- lumière du sol vue de dessus : elle éclaire le fond des joints et le chant des lames, trop petits pour avoir leur place dans l'atlas
  poserSols(scene, objets) {
    const l = objets.filter(o => o.sol && o.atlas >= 0 && !/palette/.test(o.source?.name)); if (!l.length) return; const t = this.petit ? 512 : 1024; this.sols = { scene, liste: l.map(o => o.maille), atlas: l[0].atlas, carte: cible(t, t), cam: new THREE.Camera() }; this.sols.cam.layers.set(21); this.sols.cam.matrixWorldAutoUpdate = false; for (const m of this.sols.liste) m.layers.enable(21)
    this.mSol = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { carte: { value: null }, lieu: { value: this.lieu }, decal: { value: new THREE.Vector2() } }, vertexShader: `attribute vec2 uv1; uniform vec4 lieu; uniform vec2 decal; varying vec2 vUv; varying float vH; void main() { vUv = uv1; vec4 p = modelMatrix * vec4(position, 1.); vH = normalize(mat3(modelMatrix) * normal).y; gl_Position = vec4((p.xz - lieu.xy) * lieu.zw * 2. - 1. + decal, 0., 1.); }`, fragmentShader: 'varying vec2 vUv; varying float vH; uniform sampler2D carte; void main() { if (vH < .95) discard; gl_FragColor = texture2D(carte, vUv); }' })
  }
  dessus(a) {
    const S = this.sols, g = this.rendu, d = this.mSol.uniforms.decal.value, k = 2 / S.carte.width, v = S.vus ??= []; S.liste.forEach((m, i) => { v[i] = m.visible; m.visible = true; m.frustumCulled = false }); this.mSol.uniforms.carte.value = a.lum.texture; S.scene.overrideMaterial = this.mSol; g.setRenderTarget(S.carte); g.setClearColor(0, 0); g.clear()
    d.set(k, k); g.render(S.scene, S.cam); d.set(-k, -k); g.render(S.scene, S.cam); d.set(0, 0); g.render(S.scene, S.cam); S.scene.overrideMaterial = null; S.liste.forEach((m, i) => { m.visible = v[i]; m.frustumCulled = true }); g.setRenderTarget(null)      // deux dessins décalés d'un point, puis le bon : aucun joint ne reste vide
  }

  // ---- fenêtres (direction du ciel) ; copie des réglages d'un autre jeu de cartes
  fenetres(liste) { const u = this.mDir.uniforms; liste.slice(0, NF).forEach((f, i) => { u.fenA.value[i].copy(f.boite.min).sub(ORIGINE); u.fenB.value[i].copy(f.boite.max).sub(ORIGINE); u.fenP.value[i] = f.piece }) }
  suivre(L) { this.h = L.h; this.hCible = L.hCible; this.hDuree = L.hDuree; this.hDepart = L.hDepart; this.hTemps = L.hTemps; for (const s of this.sources) { const q = L.source(s.id); Object.assign(s.etat, q.etat); s.eclat.copy(q.eclat); s.elan.copy(q.elan) } this.bouge = true }
  octets() { let o = 0; for (const a of this.liste) o += a.t ** 2 * 8 + a.dir.width ** 2 * 8 + (a.pos ? a.pos.width ** 2 * 12 : 0) + a.lots.length * (a.t ** 2 * 4 + 2 * Math.min(a.t, 512) ** 2 * 4); return o }
  fermer() { this.fini = true; for (const a of this.liste) { [a.lum, a.dir, a.pos, a.nor].forEach(c => c?.dispose()); a.lots.forEach(l => [l.c, l.a, l.b].forEach(c => c.dispose())) } this.sols?.carte.dispose(); this.mSol?.dispose(); [this.mSomme, this.mDir, this.mRanger].forEach(m => m.dispose()) }
}

// ombres de contact des meubles mobiles, vues d'en haut : une petite carte du sol, redessinée quand un meuble bouge
const OMBRE_S = /* glsl */`varying vec2 vUv; uniform vec4 lieu, plan; uniform vec2 taille; void main() { vec2 d = position.xy * taille, p = lieu.xy + vec2(d.x * lieu.z + d.y * lieu.w, -d.x * lieu.w + d.y * lieu.z); vUv = position.xy * .5 + .5; gl_Position = vec4((p - plan.xy) * plan.zw * 2. - 1., 0., 1.); }`
export class Ombres {
  constructor({ rendu, passe, plan }) {      // 1 partout au départ : pas d'ombre
    const B = plan.pieces.map(p => p.boite), x0 = Math.min(...B.map(b => b[0][0])), z0 = Math.min(...B.map(b => b[0][2])), x1 = Math.max(...B.map(b => b[1][0])), z1 = Math.max(...B.map(b => b[1][2]))
    Object.assign(this, { rendu, passe, plan, meubles: [], lieu: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)), carte: cible(1024, 1024, { type: THREE.UnsignedByteType }) }); this.vider(); rendu.setRenderTarget(null)
  }
  vider() { const g = this.rendu; g.setRenderTarget(this.carte); g.setClearColor(0xffffff, 1); g.clear(); g.setClearColor(0, 0) }
  async charger(base, noeud) {
    const g = this.carre = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    for (const m of this.plan.meubles ?? []) {
      const o = noeud(m.noeud); if (!o || !m.ombre) continue; const e = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ'), p0 = o.position.clone(); let t; try { t = texture(await image(base + m.ombre)) } catch { continue }
      const mat = new THREE.ShaderMaterial({ vertexShader: OMBRE_S, fragmentShader: 'varying vec2 vUv; uniform sampler2D a; void main() { gl_FragColor = vec4(texture2D(a, vUv).rrr, 1.); }', depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, uniforms: { a: { value: t }, lieu: { value: new THREE.Vector4() }, taille: { value: new THREE.Vector2(...m.ombre_demi) }, plan: { value: this.lieu } } })
      const maille = new THREE.Mesh(g, mat); maille.frustumCulled = false; this.meubles.push({ o, mat, maille, e, angle: e.y, rot: m.rot ?? 0, dx: m.centre[0] - p0.x, dz: m.centre[1] - p0.z })
    }
    this.placer()
  }
  placer() {      // relit la place des meubles et redessine leurs ombres ; l'angle compte depuis la place d'origine
    if (!this.meubles.length) return; this.vider()
    for (const m of this.meubles) { const p = m.o.position, d = m.e.setFromQuaternion(m.o.quaternion, 'YXZ').y - m.angle, c = Math.cos(d), s = Math.sin(d), a = d + m.rot; m.mat.uniforms.lieu.value.set(p.x + m.dx * c + m.dz * s, p.z - m.dx * s + m.dz * c, Math.cos(a), Math.sin(a)); this.passe.rendu.setRenderTarget(this.carte); this.rendu.render(m.maille, this.passe.camera) }
    this.rendu.setRenderTarget(null)
  }
  fermer() { this.carte.dispose(); this.carre?.dispose(); for (const m of this.meubles) { m.mat.uniforms.a.value.dispose(); m.mat.dispose() } }
}
