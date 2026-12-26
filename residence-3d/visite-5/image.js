// Chaîne d'image du niveau 2 : grande image en demi-flottants (bords lissés), halo des lampes, affinage à l’arrêt, puis table de couleurs et léger grain contre les bandes.
import * as THREE from 'three'
import { matierePasse, cible, GRAIN } from './passe.js'

const REDUIT = c => /* glsl */`varying vec2 vUv; uniform sampler2D image; uniform vec2 pas, part; uniform float premier; ${c}
vec3 lu(vec2 d) { vec3 c = texture2D(image, min((vUv + d * pas), 1.) * part).rgb; if (premier < .5) return c; c = ouvrir(c); float m = max(c.r, max(c.g, c.b)); return min(c * smoothstep(1.4, 5., m), vec3(40.)) / (1. + m * .15); }      // seules les zones plus claires qu'un blanc de papier débordent
void main() { vec3 c = lu(vec2(0.)) * .125 + (lu(vec2(-1., -1.)) + lu(vec2(1., -1.)) + lu(vec2(-1., 1.)) + lu(vec2(1., 1.))) * .125 + (lu(vec2(-2., 0.)) + lu(vec2(2., 0.)) + lu(vec2(0., -2.)) + lu(vec2(0., 2.))) * .0625 + (lu(vec2(-2., -2.)) + lu(vec2(2., -2.)) + lu(vec2(-2., 2.)) + lu(vec2(2., 2.))) * .03125; gl_FragColor = vec4(c, 1.); }`
const AGRANDIT = /* glsl */`varying vec2 vUv; uniform sampler2D image; uniform vec2 pas; uniform float dose;
void main() { vec3 c = vec3(0.); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) c += texture2D(image, vUv + vec2(x, y) * pas).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(c * dose / 16., 1.); }`
const FIN = c => /* glsl */`varying vec2 vUv; uniform sampler2D image, halo; uniform vec2 part; uniform float dose, percee; ${c}${GRAIN}
void main() { vec4 t = texture2D(image, vUv * part); float a = percee > 0. ? clamp(t.a, 0., 1.) : 1.; vec3 c = ouvrir(t.rgb / max(a, 1e-3)); if (dose > 0.) c += texture2D(halo, vUv).rgb * dose; gl_FragColor = vec4((versEcran(c) + (grain(gl_FragCoord.xy) - .5) / 255.) * a, a); }`      // percee : pendant l'arrivée en vol, le dehors est vide et laisse voir ce qui est dessous
const COPIE = /* glsl */`varying vec2 vUv; uniform sampler2D image; uniform vec2 part; uniform float a; void main() { gl_FragColor = vec4(texture2D(image, vUv * part).rgb, a); }`

export class Chaine {
  constructor({ rendu, passe, table, tableCouleurs, ech = 4, etages = 5, percee = { value: 0 } }) {
    Object.assign(this, { rendu, passe, ech, etages, l: 0, h: 0, part: new THREE.Vector2(1, 1) }); const t = { tableCouleurs: { value: tableCouleurs } }, plus = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }
    this.mR = matierePasse(REDUIT(table), { image: { value: null }, pas: { value: new THREE.Vector2() }, part: { value: new THREE.Vector2(1, 1) }, premier: { value: 0 }, ...t }); this.mA = matierePasse(AGRANDIT, { image: { value: null }, pas: { value: new THREE.Vector2() }, dose: { value: 1 } }, plus)
    this.mF = matierePasse(FIN(table), { percee, image: { value: null }, halo: { value: null }, part: { value: new THREE.Vector2(1, 1) }, dose: { value: 0 }, ...t }); this.mC = matierePasse(COPIE, { image: { value: null }, part: { value: new THREE.Vector2(1, 1) }, a: { value: 1 } }, { transparent: true })
  }
  taille(l, h) {
    if (l === this.l && h === this.h) return; this.liberer(); this.l = l; this.h = h; this.ecran = cible(l, h, { depthBuffer: true, samples: this.ech }); this.halos = []
    for (let i = 0, a = l >> 1, b = h >> 1; i < this.etages && Math.min(a, b) > 4; i++, a >>= 1, b >>= 1) this.halos.push(cible(a, b))
  }
  regler(part) { const l = Math.round(this.l * part), h = Math.round(this.h * part); this.ecran.viewport.set(0, 0, l, h); this.ecran.scissor.set(0, 0, l, h); this.ecran.scissorTest = part < 1; this.part.set(l / this.l, h / this.h); return this.ecran }
  halo() {
    const R = this.mR.uniforms, A = this.mA.uniforms; let s = null, un = this.halos.length
    for (let i = 0; i < un; i++) { R.image.value = i ? this.halos[i - 1].texture : this.ecran.texture; R.premier.value = i ? 0 : 1; if (i) R.part.value.set(1, 1); else R.part.value.copy(this.part); s = i ? this.halos[i - 1] : this.ecran; R.pas.value.set(1 / (i ? s.width : s.width * this.part.x), 1 / (i ? s.height : s.height * this.part.y)); this.passe.dessiner(this.mR, this.halos[i]) }
    for (let i = un - 1; i > 0; i--) { s = this.halos[i]; A.image.value = s.texture; A.pas.value.set(1 / s.width, 1 / s.height); A.dose.value = .85; this.passe.dessiner(this.mA, this.halos[i - 1]) }
  }
  // affinage : à l'arrêt, plusieurs images décalées d'une fraction de point sont fondues en une seule
  cumuler(n) { if (!this.cumul) this.cumul = cible(this.l, this.h); const u = this.mC.uniforms; u.image.value = this.ecran.texture; u.part.value.copy(this.part); u.a.value = 1 / n; this.passe.dessiner(this.mC, this.cumul) }
  finir(dose, cumul) { const u = this.mF.uniforms; u.image.value = cumul ? this.cumul.texture : this.ecran.texture; if (cumul) u.part.value.set(1, 1); else u.part.value.copy(this.part); u.halo.value = this.halos[0]?.texture ?? null; u.dose.value = dose; this.passe.dessiner(this.mF, null) }
  octets() { return this.l * this.h * 8 * (1 + this.ech * 1.5 + (this.cumul ? 1 : 0) + 1 / 3) }
  liberer() { this.ecran?.dispose(); this.cumul?.dispose(); this.cumul = null; this.halos?.forEach(c => c.dispose()); this.halos = []; this.l = this.h = 0 }      // rend la mémoire, garde les programmes
  fermer() { this.liberer(); [this.mR, this.mA, this.mF, this.mC].forEach(m => m.dispose()) }
}

// niveau 1 quand la toile ne lisse pas les bords elle-même (on vient du niveau 2) : même dessin, passé par une image lissée
export class Lissage {
  constructor({ rendu, passe, ech = 4 }) { Object.assign(this, { passe, ech, m: matierePasse(COPIE, { image: { value: null }, part: { value: new THREE.Vector2(1, 1) }, a: { value: 1 } }) }) }
  taille(l, h) { if (this.ecran?.width === l && this.ecran.height === h) return; this.ecran?.dispose(); this.ecran = cible(l, h, { type: THREE.UnsignedByteType, depthBuffer: true, samples: this.ech }); this.m.uniforms.image.value = this.ecran.texture }
  poser() { this.passe.dessiner(this.m, null) }
  liberer() { this.ecran?.dispose(); this.ecran = null }
  fermer() { this.liberer(); this.m.dispose() }
}
