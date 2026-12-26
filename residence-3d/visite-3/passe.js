// Petits outils communs : dessin plein cadre, lecture d'images sans conversion de couleur.
import * as THREE from 'three'

export const GRAIN = /* glsl */`float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }\n`
export const SOMMET = /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`

// un seul grand triangle, réutilisé par toutes les passes plein cadre
export class Passe {
  constructor(rendu) {
    this.rendu = rendu; this.camera = new THREE.Camera()
    const g = this.forme = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    this.maille = new THREE.Mesh(g); this.maille.frustumCulled = false; this.maille.matrixWorldAutoUpdate = false
  }
  dessiner(matiere, cible = null, face = 0, etage = 0) { this.maille.material = matiere; this.rendu.setRenderTarget(cible, face, etage); this.rendu.render(this.maille, this.camera) }
  fermer() { this.forme.dispose() }
}
export const matierePasse = (fragmentShader, uniforms, plus = {}) => new THREE.ShaderMaterial({ vertexShader: SOMMET, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...plus })

export async function image(url) {
  const r = await fetch(url); if (!r.ok) throw Error(`fichier absent : ${url}`)
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}
// texture prête à l'emploi ; l'image du processeur est rendue dès qu'elle est sur la carte
export function texture(im, plus = {}) {
  const t = new THREE.Texture(im); Object.assign(t, { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace, needsUpdate: true }, plus)
  t.onUpdate = () => { im.close?.(); t.onUpdate = null }; return t
}
export const cible = (l, h, plus = {}) => { const c = new THREE.WebGLRenderTarget(Math.max(1, l), Math.max(1, h), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...plus }); return c }
export const unie = (r, v, b, a = 255) => { const t = new THREE.DataTexture(new Uint8Array([r, v, b, a]), 1, 1); t.needsUpdate = true; return t }
// glisse douce, indépendante de la cadence
export const vers = (a, b, dt, duree) => Math.abs(b - a) < 1e-4 * Math.max(1, Math.abs(b)) ? b : a + (b - a) * (1 - Math.exp(-dt / duree))
