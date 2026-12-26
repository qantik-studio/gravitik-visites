// Vue 3D libre d'un bien en nuage de points : on tourne et on monte autour du bien, du doigt ou à la souris.
// scene.json, écrit par scripts/assembler_v3.py (repère three.js, mètres, Y en haut) :
//   (lecteur du mas provençal, repris tel quel pour la Résidence)
//   splat, splat_telephone (facultatif, plus léger), transform {position, quaternion, scale}, focale_entrainement (pixels), fov,
//   cible [x, y, z], distance [min, départ, max], hauteur_deg [min, départ, max], azimut_depart_deg,
//   hauteur_min [[distance, degrés], [distance, degrés]], portrait {clés de cadrage pour le téléphone tenu droit},
//   sol_mesh (sol opaque), relief (paysage au loin et ciel), arbres (images d'arbres, facultatif), heures (maquette, facultatif)
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { champ, flou, hauteurMin, resolution } from './reglages_be98ac51.js'

const [cv, attente, aide, charge] = ['vue', 'attente', 'aide', 'charge'].map(i => document.getElementById(i))
const Q = new URLSearchParams(location.search), deg = THREE.MathUtils.degToRad
let minuterie, dirty = true
const marque = () => { dirty = true }
// La barre du bas, une seule pour toute la page : le tour en première moitié, l'appartement en seconde. Elle n'avance que dans un sens
const lien = document.getElementById('entrer'); let jauges = 0, avancee = performance.now()
const jauge = p => { if (p <= jauges) return; jauges = p; avancee = performance.now(); charge.style.width = 100 * Math.min(1, p) + '%'; charge.style.opacity = p < 1 ? 1 : 0 }
const bloquer = () => { lien.classList.add('bloque'); lien.setAttribute('aria-disabled', 'true'); jauges = 0; charge.style.transition = 'none'; charge.style.width = 0; void charge.offsetWidth; charge.style.transition = ''; avancee = performance.now() }
const liberer = () => { lien.classList.remove('bloque'); lien.removeAttribute('aria-disabled'); jauge(1) }

// Une phrase sur l'image d'ouverture, quand la vue 3D ne peut pas être montrée
function note(texte, relance) {
  clearTimeout(minuterie); attente.classList.remove('cache'); charge.style.opacity = 0
  aide.textContent = texte; aide.classList.remove('cache')
  if (relance) addEventListener('pointerup', () => location.reload(), { once: true })
}
const echec = e => { note("La vue 3D n'a pas pu se charger. Touchez l'image pour réessayer", true); throw e }
const lire = (u, forme) => fetch(u).then(r => { if (!r.ok) throw Error(u + ' : ' + r.status); return r[forme]() })

const S = await lire('scene_aa840ce2.json', 'json').catch(echec)
let renderer
try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: true, powerPreference: 'high-performance' }) }
catch (e) { note('Cet appareil ne peut pas afficher la vue 3D'); throw e }
renderer.setClearColor(0x000000, 0)
const scene = new THREE.Scene(), tl = new THREE.TextureLoader()
const texture = async (u, reglage) => Object.assign(await tl.loadAsync(u), { colorSpace: THREE.SRGBColorSpace }, reglage)
const NETTE = { generateMipmaps: false, minFilter: THREE.LinearFilter }

// Fond en relief (au-delà du splat) : bande de panorama rendue avec sa profondeur. Le maillage est posé à la distance réelle de
// chaque point vu depuis l'œil du rendu, la couleur y est reprojetée depuis cet œil : les collines gardent leur place quand on
// tourne, pour le poids d'une image. Le ciel seul reste à l'infini.
// Heures (maquette) : uMix fond la bande d'un moment dans celle du suivant, uT teinte le splat, le sol et les arbres.
const REL = S.relief, uT = { value: new THREE.Vector3(1, 1, 1) }, aFond = { value: 0 }
const uB = { tB: { value: null }, tB2: { value: null }, tF: { value: null }, tF2: { value: null }, uMix: { value: 0 }, uJ: { value: new THREE.Vector3(1, 1, 1) }, oeilB: { value: new THREE.Vector3(...REL.oeil) },
  bP: { value: new THREE.Vector4(deg(REL.el[0]), deg(REL.el[1]), REL.h, REL.pad) } }
// jour et nuit se fondent dans les couleurs de l'écran, comme les points : sans cela le sol et le nuage ne s'assombriraient pas ensemble
const FONDU = `vec3 ecran(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
  vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
  #define MELANGE(a, b) lin(mix(ecran(a) * uJ, ecran(b), uMix))
`
// deux plans : les collines détourées (tB, dont l'opacité vaut aussi la nuit) devant la mer et le ciel seuls (tF)
const BANDE = FONDU + `uniform sampler2D tB, tB2, tF, tF2; uniform float uMix; uniform vec3 oeilB, uJ; uniform vec4 bP;
  vec2 angles(vec3 p){ vec3 d = normalize(p - oeilB); return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, clamp((asin(clamp(d.y, -1., 1.)) - bP.x) / (bP.y - bP.x), 0., 1.)); }
  vec4 colline(vec3 p){ vec2 a = angles(p); float H = bP.z + 2. * bP.w, moitie = step(0.5, a.x), y = moitie * H + bP.w + (1. - a.y) * bP.z;
    vec2 t = vec2(fract(a.x * 2.), 1. - y / (2. * H)); vec4 c = texture2D(tB, t);
    c.rgb = uMix > 0. ? MELANGE(c.rgb, texture2D(tB2, t).rgb) : c.rgb * uJ; return c; }
  vec3 mer(vec3 p){ vec2 a = angles(p); return uMix > 0. ? MELANGE(texture2D(tF, a).rgb, texture2D(tF2, a).rgb) : texture2D(tF, a).rgb * uJ; }
  vec3 bande(vec3 p){ vec4 c = colline(p); return mix(mer(p), c.rgb, c.a); }`
const uS = { tL2: { value: null }, tP2: { value: null } }   // sol de nuit, chargé par nuit.js
const SOMMETS = 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'

// Ciel : un dôme qui suit la caméra, dessiné en premier. Donné à scene.background, ce panorama serait d'abord converti en cube,
// bien plus lourd en mémoire graphique.
async function cielDome(u) {
  const t = await texture(u, { ...NETTE, wrapS: THREE.RepeatWrapping })
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { t: { value: t }, t2: { value: null }, f: { value: 0 }, j: { value: new THREE.Vector3(1, 1, 1) }, etoiles: { value: 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww; }',
    fragmentShader: FONDU.replace(/uJ/g, 'j').replace(/uMix/g, 'f') + `uniform sampler2D t, t2; uniform float f, etoiles; uniform vec3 j; varying vec3 vD;
      vec3 h3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
      float ciel(vec3 d){ vec3 q = d * 90., c = floor(q); vec3 h = h3(c); float e = step(.965, h.x), r = length(fract(q) - .3 - .4 * h.yzx);   // une étoile au plus par case
        return e * smoothstep(.055 + .05 * h.z, .0, r) * (.25 + .75 * h.y * h.y) * smoothstep(.0, .22, d.y); }
      void main(){ vec3 d = normalize(vD); vec2 a = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1., 1.)) * 0.31830989 + 0.5);
        vec3 c = texture2D(t, a).rgb; c = f > 0. ? MELANGE(c, texture2D(t2, a).rgb) : c * j; if (etoiles > 0.) c += ciel(d) * etoiles * .5;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }` }))
  m.renderOrder = -10; m.frustumCulled = false; m.name = 'ciel'; scene.add(m); marque()
}

async function reliefMaillage(o) {
  const im = new Image(); im.src = o.prof
  const [atlas, tR, fond] = await Promise.all([texture(o.atlas, NETTE), texture(o.rubans, { ...NETTE, wrapS: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace }), texture(o.fond, { ...NETTE, wrapS: THREE.RepeatWrapping }), im.decode()]); uB.tB.value = atlas; uB.tF.value = fond; aFond.value = 1
  const c2 = document.createElement('canvas'); c2.width = o.nc; c2.height = o.nr
  const g = c2.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, o.nc, o.nr).data
  const nc = o.nc, nr = o.nr, pos = new Float32Array(nc * nr * 3), L = Math.log(o.dmax / o.dmin)
  const E = o.oeil, eh = deg(o.el[1]), eb = deg(o.el[0]), [cx, cz] = S.sol_mesh.centre, bord = S.sol_mesh.fondu[1] + 11
  for (let r = 0; r < nr; r++) {
    const el = eh + (eb - eh) * (r * (o.h - 1) / (nr - 1) + 0.5) / o.h, ce = Math.cos(el), se = Math.sin(el)
    for (let j = 0; j < nc; j++) {
      const k = r * nc + j, q = px[k * 4] * 256 + px[k * 4 + 1], d = o.dmin * Math.exp(q / 65535 * L)
      const th = ((Math.floor(j * o.w / nc) + 0.5) / o.w - 0.5) * 2 * Math.PI
      let x = E[0] + d * ce * Math.cos(th), y = E[1] + d * se, z = E[2] + d * ce * Math.sin(th)
      if (Math.hypot(x - cx, z - cz) < bord) y -= 0.4   // sous le sol opaque du proche, qui le recouvre
      pos.set([x, y, z], k * 3)
    }
  }
  const idx = new Uint32Array((nr - 1) * nc * 6); let n = 0
  for (let r = 0; r < nr - 1; r++) for (let j = 0; j < nc; j++) {
    const a = r * nc + j, b = r * nc + (j + 1) % nc, c = a + nc, d = b + nc; idx.set([a, c, b, b, c, d], n); n += 6 }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1))
  // chaque plan d'arbres en deux passes : les pleins d'abord, puis leurs bords fondus sans marquer la profondeur ; sinon le bord flou d'un arbre
  // cachait celui de derrière et laissait un liseré de ciel
  const arbres = (g, nom, uniforms, vertexShader, corps) => { for (const bord of [false, true]) {
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms, vertexShader, side: THREE.DoubleSide, transparent: bord, depthWrite: !bord, fragmentShader: BANDE + corps + `
        ${bord ? 'if (c.a < .02 || c.a >= .5) discard; gl_FragColor = vec4(c.rgb, 2. * c.a);' : 'if (c.a < .5) discard; gl_FragColor = vec4(c.rgb, 1.);'}
        #include <colorspace_fragment>
      }` }))
    m.renderOrder = -2; m.frustumCulled = false; m.name = bord ? nom + '_bord' : nom; scene.add(m)
  } }
  arbres(geo, 'relief', uB, SOMMETS, 'varying vec3 vP; void main(){ vec4 c = colline(vP);')
  // les crêtes proches : un ruban dressé sur le sommet, où ne restent que les arbres de devant (canal du masque : vraie distance de chaque arbre)
  const pR = [], cR = [], iR = []
  for (const r of o.ourlets) for (let k = 0; k < r.u.length; k++) {
    const a = (r.u[k] - .5) * 2 * Math.PI, x = E[0] + r.d[k] * Math.cos(a), z = E[2] + r.d[k] * Math.sin(a), n = pR.length / 3
    for (const h of [-3, 16]) { pR.push(x, r.h[k] + h, z); cR.push(...[0, 1, 2].map(c => r.canal % 3 === c ? 1 : 0), r.canal < 3 ? .5 : 0) }
    if (k) iR.push(n - 2, n, n - 1, n - 1, n, n + 1)
  }
  const gR = new THREE.BufferGeometry(); gR.setAttribute('position', new THREE.Float32BufferAttribute(pR, 3)); gR.setAttribute('canal', new THREE.Float32BufferAttribute(cR, 4)); gR.setIndex(iR)
  arbres(gR, 'cretes', { ...uB, tR: { value: tR } }, 'attribute vec4 canal; varying vec4 vC; ' + SOMMETS.replace('void main(){', 'void main(){ vC = canal;'),
    'uniform sampler2D tR; varying vec3 vP; varying vec4 vC; void main(){ vec4 c = colline(vP); vec2 a = angles(vP); a.y = clamp(a.y, .002, .998) * .5 + vC.w; c.a *= smoothstep(.25, .75, dot(texture2D(tR, a).rgb, vC.rgb));')
  // la mer : un disque plat à sa vraie hauteur, jusqu'à l'horizon, toujours derrière les collines
  const eau = new THREE.Mesh(new THREE.RingGeometry(40, 60000, 96, 24).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: uB, vertexShader: SOMMETS, depthTest: false, depthWrite: false,
    fragmentShader: BANDE + `varying vec3 vP;
      void main(){ gl_FragColor = vec4(mer(vP), 1.);
        #include <colorspace_fragment>
      }` }))
  eau.position.set(E[0], o.mer, E[2]); eau.renderOrder = -5; eau.frustumCulled = false; eau.name = 'mer'; scene.add(eau); marque()
}

// Sol opaque sous le splat : le relief réel, texturé par deux vues verticales projetées depuis leur point de prise (large et
// proche). Vu de biais, l'herbe du splat est en partie transparente : derrière, on voit le vrai sol, plus le ciel.
async function solMaillage(o) {
  const net = { anisotropy: renderer.capabilities.getMaxAnisotropy() }
  const [octets, tL, tP] = await Promise.all([lire(o.h, 'arrayBuffer'), texture(o.large, net), texture(o.proche, net)])
  const h = new Int16Array(octets), n = o.n, R = (n - 1) * o.pas / 2
  const geo = new THREE.PlaneGeometry(2 * R, 2 * R, n - 1, n - 1); geo.rotateX(-Math.PI / 2)
  const p = geo.attributes.position
  for (let k = 0; k < p.count; k++) {   // PlaneGeometry tourné : sommets par lignes de z croissant, colonnes de x croissant
    const row = Math.floor(k / n), col = k % n
    p.setXYZ(k, o.centre[0] - R + col * o.pas, h[row * n + col] / 100, o.centre[1] - R + row * o.pas)
  }
  geo.computeBoundingSphere()
  const V = a => new THREE.Vector3(...a), pr = q => ({ e: V(q.oeil), a: V(q.avant), r: V(q.droite), u: V(q.haut), f: q.f })
  const mat = new THREE.ShaderMaterial({ vertexShader: SOMMETS,
    uniforms: { ...uS, tL: { value: tL }, tP: { value: tP }, L: { value: pr(o.prises.large) }, P: { value: pr(o.prises.proche) }, teinte: uT,
      c: { value: new THREE.Vector2(...o.centre) }, fondu: { value: new THREE.Vector2(...o.fondu) }, aFond, ...uB },
    fragmentShader: BANDE + `struct Prise { vec3 e; vec3 a; vec3 r; vec3 u; float f; };
      uniform sampler2D tL, tP, tL2, tP2; uniform Prise L, P; uniform vec3 teinte; uniform vec2 c, fondu; uniform float aFond; varying vec3 vP;
      vec2 proj(Prise q){ vec3 d = vP - q.e; float z = dot(d, q.a); return vec2(.5 + q.f * dot(d, q.r) / z, .5 + q.f * dot(d, q.u) / z); }
      void main(){
        vec2 uP = proj(P), b = min(uP, 1. - uP);
        float k = smoothstep(0., .06, min(b.x, b.y)); vec2 uL = proj(L); vec3 col = mix(texture2D(tL, uL).rgb, texture2D(tP, uP).rgb, k) * teinte;   // la vue proche, fondue vers ses bords
        col = uMix > 0. ? MELANGE(col, mix(texture2D(tL2, uL).rgb, texture2D(tP2, uP).rgb, k)) : col * uJ;
        float r = length(vP.xz - c); if (r > fondu.y) discard;
        gl_FragColor = vec4(mix(col, bande(vP), smoothstep(fondu.x, fondu.y, r) * aFond), 1.);   // vers le bord, fondu dans le paysage du lointain
        #include <colorspace_fragment>
      }`,
  })   // opaque : dessiné avant le splat, qui n'écrit pas la profondeur (transparent, il recouvrait arbres et ombres)
  const m = new THREE.Mesh(geo, mat); m.renderOrder = -1; m.name = 'sol'; scene.add(m); marque()
}

const camera = new THREE.PerspectiveCamera(S.fov, 1, 0.1, 70000)   // le relief va jusqu'aux monts lointains
// À chaque mouvement, les points sont recopiés avec leur place par rapport à l'œil. En nombres courts (16 bits), chacun saute alors
// d'un demi-pixel : les façades fourmillent. En nombres longs, non, pour 32 octets de plus par point (essais_v3b/lecteur/controle/scintille.py).
// Il faut pour cela écrire 36 octets par pixel d'un coup : un appareil ancien qui ne sait pas le faire garde les nombres courts.
function longs(g) {
  const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f)
  const T = [g.RGBA32UI, g.RGBA32UI, g.RGBA8].map((q, i) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, q, 4, 4)
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0 + i, g.TEXTURE_2D, t, 0); return t })
  const oui = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE
  g.deleteFramebuffer(f); T.forEach(t => g.deleteTexture(t)); renderer.resetState(); return oui
}
// Tri des points par profondeur devant la caméra, comme à l'entraînement. Par distance à l'œil (?radial=1, pour comparer), l'ordre
// ne tiendrait mieux que si la caméra pivotait sur place : ici elle tourne toujours autour du bien.
const spark = new SparkRenderer({ renderer, onDirty: marque, sortRadial: Q.get('radial') === '1', accumExtSplats: longs(renderer.getContext()) })
scene.add(spark)
// un arbre que la caméra frôle s'efface en douceur : de tout près, ses points ne sont plus que de grandes taches floues devant la maison.
// Ces deux distances se resserrent pendant le vol vers la terrasse (entree.js), pour que la façade reste là.
const proche = new THREE.Vector2(8, 13)
{ const m = spark.material, avant = m.vertexShader; m.uniforms.proche = { value: proche }; m.vertexShader = avant.replace('void main()', 'uniform vec2 proche;\nvoid main()').replace('+ renderToViewPos;', '+ renderToViewPos;\n    float pres = smoothstep(proche.x, proche.y, length(viewCenter)); if (pres < .02) { return; } rgba.a *= pres * pres;')
  if (m.vertexShader === avant) console.warn('effacement de près absent') ; m.needsUpdate = true }
const autre = /^[\w-]+\.spz$/.exec(Q.get('splat') ?? '')   // essais : ?splat=mini.spz, un fichier du même dossier et rien d'autre
// Téléphone : un fichier plus léger, fait pour la taille de son écran. Moins de points à télécharger, à trier et à dessiner.
const telephone = Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer: coarse)').matches
const splat = new SplatMesh({ url: autre?.[0] ?? (telephone && S.splat_telephone || S.splat), onProgress: e => { if (e.total) jauge(.5 * e.loaded / e.total) } })
splat.position.set(...S.transform.position); splat.quaternion.set(...S.transform.quaternion); splat.scale.setScalar(S.transform.scale ?? 1)
scene.add(splat)

const ctl = new OrbitControls(camera, cv), debout = matchMedia('(orientation: portrait)')   // même test que l'image d'attente
ctl.enabled = false; ctl.enablePan = false; ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.rotateSpeed = 0.55; ctl.zoomSpeed = 0.6
let touche = false, bas = deg(S.hauteur_deg[0])
ctl.addEventListener('change', marque)
ctl.addEventListener('start', () => { touche = true; aide.classList.add('cache') })
// Cadrage de l'écran couché ou du téléphone tenu droit. Si l'écran tourne en cours de visite, le visiteur garde son angle.
function cadrer() {
  const C = debout.matches ? { ...S, ...S.portrait } : S, [dmin, d0, dmax] = C.distance
  const az = touche ? ctl.getAzimuthalAngle() : deg(C.azimut_depart_deg), phi = touche ? ctl.getPolarAngle() : deg(90 - C.hauteur_deg[1])
  ctl.target.set(...C.cible); ctl.minDistance = dmin; ctl.maxDistance = dmax; ctl.minPolarAngle = deg(90 - C.hauteur_deg[2])
  camera.position.setFromSphericalCoords(d0, phi, az).add(ctl.target); ctl.update(); marque()
}
debout.addEventListener('change', cadrer); cadrer()

// Fluidité pendant les gestes (23/12/2026, essayée d'abord à part) :
//  1. les points ne sont recopiés et triés que si la vue a tourné de TRI_DEG, au plus toutes les TRI_MS, puis une fois à l'arrêt.
//     Laissé à lui-même, le moteur le fait à chaque image. Avec les nombres longs, les points gardent leur place dans le monde :
//     entre deux tris l'image reste juste, seul l'ordre a un peu de retard ;
//  2. le canevas garde sa taille : en mouvement, seul son coin bas gauche est dessiné, puis agrandi par la page ;
//  3. le téléphone ouvre à la netteté de mouvement, et ne la dépasse qu'à l'arrêt.
// Les heures (maquette) reteintent les points sans que la vue bouge : le moteur garde alors son rythme.
const TRI_MS = 100, TRI_DEG = 1.5, leger = !S.heures
const fin = Math.min(devicePixelRatio || 1, 2), confort = telephone ? Math.min(fin, 1.5) : fin, res = resolution(fin, confort, confort)
let fixe = '', fige = false, mouvement = 0   // fige : caméra à l'arrêt, image refaite à pleine résolution
let plein = false, peine = 0   // plein : pendant le vol, le tour garde la netteté de l'arrêt (sinon la façade devient floue d'un coup en quittant le film) ; peine : images trop lentes d'affilée, qui rendent la netteté de mouvement
function taille() {
  const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return
  if (fixe !== w + 'x' + h) { fixe = w + 'x' + h; renderer.setPixelRatio(res.max); renderer.setSize(w, h, false) }
  const d = fige || plein ? res.max : res.dpr, L = Math.min(cv.width, Math.ceil(w * d)), H = Math.min(cv.height, Math.ceil(h * d))
  renderer.setViewport(0, 0, L / res.max, H / res.max); cv.style.transform = L < cv.width || H < cv.height ? `scale(${cv.width / L}, ${cv.height / H})` : ''
  camera.aspect = w / h; camera.fov = champ(camera.aspect, S.fov); camera.updateProjectionMatrix()
  spark.preBlurAmount = flou(H, camera.fov, S.focale_entrainement); spark.blurAmount = 0   // blurAmount éclaircit chaque point élargi, preBlurAmount non
  marque()
}
addEventListener('resize', taille); taille()

let mene = false, dort = false      // mene : pendant le vol vers l'appartement, c'est lui qui place la caméra et demande chaque image ; dort : le visiteur est dedans, le tour ne dessine plus
let soiree = null, complet = false, pret = false, perdu = false, dessinee = false, avant = performance.now()
// L'ordre des points ne dépend que de la direction du regard ; la place ne compte que pour ceux passés derrière la caméra ou revenus devant.
const triD = new THREE.Vector3(), triP = new THREE.Vector3(Infinity, 0, 0), regard = new THREE.Vector3(); let triT = 0
function trier(t, arret) {
  if (spark.sorting) return
  camera.updateMatrixWorld(); camera.getWorldDirection(regard)
  const a = regard.angleTo(triD) / Math.PI * 180, d = camera.position.distanceTo(triP)
  if (a < .02 && d < .01 || !arret && (t - triT < TRI_MS || a < TRI_DEG && d < 2)) return
  triT = t; triD.copy(regard); triP.copy(camera.position); spark.update({ scene, camera }).catch(e => console.warn('tri', e))
}
function boucle(t) { if (perdu || dort || mene) return; requestAnimationFrame(boucle); dessiner(t) }
function dessiner(t) {
  const dt = t - avant; avant = t
  if (plein) { peine = dt > 25 ? peine + 1 : 0; if (peine > 3) { plein = false; taille() } }
  else if (!fige && !mene && (pret || !dessinee) && res.image(dt, dessinee)) taille()   // avant le dessin : redimensionner vide le canevas, qui clignoterait
  // de près, la caméra reste plus haut : la limite suit la distance en douceur, l'amorti du geste continue par-dessus
  bas += (deg(hauteurMin(ctl.getDistance(), S.hauteur_min)) - bas) * (1 - Math.exp(-Math.min(dt, 100) / 150))
  ctl.maxPolarAngle = Math.PI / 2 - bas
  const bouge = mene || ctl.update()
  if (bouge) { mouvement = t; if (fige) { fige = false; taille() } }
  else if (pret && !fige && res.dpr < res.max && t - mouvement > 250) { fige = true; taille() }
  if (soiree && pret && soiree.image(dt)) { mouvement = t; if (fige) { fige = false; taille() } }
  else if (leger && pret) trier(t, !bouge && t - mouvement > 60)
  dessinee = dirty || bouge
  if (!dessinee) return
  dirty = false; renderer.render(scene, camera)
  if (complet && !pret && spark.activeSplats) ouvrir()   // points triés et dessinés une première fois
}
requestAnimationFrame(boucle)
function ouvrir() {
  document.body.classList.add('pret'); spark.autoUpdate = !leger; pret = ctl.enabled = true; cv.style.visibility = 'visible'; attente.classList.add('cache'); jauge(.5)
  aide.classList.remove('cache'); minuterie = setTimeout(() => aide.classList.add('cache'), 6000)
}
Promise.all([splat.initialized, solMaillage(S.sol_mesh), reliefMaillage(REL), S.heures ? null : cielDome(REL.ciel)]).then(() => { complet = true; marque() }).catch(echec)

// Contexte graphique perdu (fréquent sur iPhone quand la page passe en arrière-plan) : l'image d'ouverture revient et la page se
// recharge, une seule fois. Nouvelle perte dans les cinq minutes : on n'insiste pas, une phrase laisse le visiteur relancer.
let relance = false
function relancer() {
  if (relance) return
  if (document.hidden) return document.addEventListener('visibilitychange', relancer, { once: true })
  relance = true; let recent = true
  try { recent = Date.now() - (sessionStorage.getItem('relance') ?? 0) < 3e5; sessionStorage.setItem('relance', Date.now()) } catch {}
  if (recent) note("La vue 3D s'est arrêtée. Touchez l'image pour la relancer", true); else location.reload()
}
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); perdu = true; if (dort) return; ctl.enabled = false; attente.classList.remove('cache'); aide.classList.add('cache'); setTimeout(relancer, 4000) })
cv.addEventListener('webglcontextrestored', () => { if (!dort) relancer() })   // certains téléphones ne rendent jamais le contexte : d'où le délai ci-dessus

// Jour et nuit : le bouton n'apparaît que si la page a sa version de nuit
const bn = document.getElementById('nuit'); let heureDite = () => {}
if (S.nuit && bn) import('./nuit_1a0ee14c.js').then(({ nuit }) => {
  soiree = nuit(S.nuit, { THREE, scene, splat, spark, camera, uB, uS, texture, telephone, marque }); bn.hidden = false
  const dire = heureDite = () => { bn.textContent = soiree.but ? 'Voir de jour' : 'Voir de nuit'; document.body.classList.toggle('noir', !!soiree.but) }
  // le bouton de visite reste éteint pendant que l'heure change : on ne vole jamais entre deux lumières
  bn.addEventListener('click', async () => { if (bn.disabled || !pret) return; bn.disabled = true; bn.classList.add('attend')
    const libre = !lien.classList.contains('bloque') && window.__vue.entree?.visite; if (libre) { bloquer(); jauge(.2) }
    try { await soiree.aller(soiree.but ? 0 : 1); dire(); if (libre) { await window.__vue.entree.accorder(); while (soiree.u !== soiree.but) { jauge(.3 + .69 * (1 - Math.abs(soiree.but - soiree.u))); await new Promise(ok => setTimeout(ok, 60)) } liberer() } } catch (e) { console.warn(e); bn.hidden = true; if (libre) liberer() }
    bn.disabled = false; bn.classList.remove('attend') })
  if (Q.get('nuit') === '1') { const v = setInterval(() => { if (pret) { clearInterval(v); bn.click() } }, 100) }
}).catch(e => console.warn('nuit', e))

// Visiter l'appartement : un vol jusqu'au séjour, sans changer de page. Si quelque chose manque, le lien ouvre la visite à part.
if (lien.dataset.vol) {
  const tour = { THREE, camera, ctl, cv, proche, marque, telephone, mener(oui) { if (mene === oui) return; mene = oui; avant = performance.now(); peine = -6; if (oui) { plein = true; fige = false } else { fige = plein; plein = false } taille(); if (!oui && !dort) requestAnimationFrame(boucle) }, image() { if (!perdu && !dort) dessiner(performance.now()) }, dormir() { dort = true }, reveiller() { if (!dort) return; dort = false; avant = performance.now(); if (mene) { peine = -6; if (!plein) { plein = true; taille() } } marque(); if (!mene) requestAnimationFrame(boucle) }, nuit: () => !!soiree?.but, fixer: n => { if (soiree?.fixer(n ? 1 : 0)) heureDite() }, assombrir: () => soiree?.charger().catch(e => console.warn('nuit', e)),
    perdu: () => perdu || renderer.getContext().isContextLost(),
    liberer() { scene.remove(splat); splat.dispose?.(); renderer.dispose(); renderer.forceContextLoss() } }
  const base = new URL(lien.dataset.vol, location.href).href; let porte = null
  const preparer = () => porte ??= import('./entree_f8cc540c.js').then(m => window.__vue.entree = m.entree(tour, { base, toile: document.getElementById('dedans'), film: Q.get('film') === '0' ? null : S.film, toileFilm: document.getElementById('film') }))
  // Le bouton ne s'allume que lorsque tout est prêt à voler (reçu, monté sur la carte, film chargé) : au clic, la caméra part aussitôt, sans attente ni zoom.
  // Un téléphone qui annonce moins de 4 Go de mémoire, ou un visiteur qui économise ses données, ne charge l'appartement qu'au clic : le bouton s'éteint alors le temps qu'il faut.
  const demande = !!navigator.connection?.saveData, petit = telephone && navigator.deviceMemory < 4; let prete = false, secours = false
  const monter = (de = 0) => preparer().then(p => p.preparer(f => jauge(de + (1 - de) * Math.min(.999, f)))).then(() => { prete = true; secours = false; liberer() })
  const panne = e => { console.warn('appartement', e); secours = true; liberer() }      // le lien ouvre alors la visite sur sa propre page
  const partir = () => { clearTimeout(minuterie); aide.classList.add('cache'); return preparer().then(p => p.entrer()).catch(e => { console.warn('vol', e); location.href = lien.href }) }
  lien.addEventListener('click', e => { if (e.ctrlKey || e.metaKey || e.shiftKey || secours) return; e.preventDefault(); if (lien.classList.contains('bloque') || !pret) return; if (prete) return partir(); pressee = true; bloquer(); monter().then(partir, panne) })
  // L'appartement se monte derrière le tour par petits morceaux, quand rien ne bouge ; si le visiteur tourne sans arrêt, il attend cinq secondes en tout, puis se monte quand même
  let pressee = false, patience = 5000; globalThis.__repos = async () => { while (!pressee && patience > 0 && performance.now() - mouvement < 320) { patience -= 60; await new Promise(ok => setTimeout(ok, 60)) } }
  const v = setInterval(() => {
    if (!pret) return; clearInterval(v)
    if (demande) return liberer(); if (petit) return preparer().then(p => p.prechauffer(f => jauge(.5 + .499 * f))).then(liberer, panne)
    monter(.5).catch(panne)
  }, 60)
  setInterval(() => { if (pret && !prete && lien.classList.contains('bloque') && !document.hidden && performance.now() - avancee > 25000) panne('plus rien ne vient') }, 2000)
}

window.__vue = { get soiree() { return soiree }, renderer, spark, splat, camera, ctl, scene, res, get pret() { return pret } }
