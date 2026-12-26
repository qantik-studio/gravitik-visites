// Couleurs : la table commune au jardin, au film et à l'appartement (AgX, contraste, finition), appliquée en toute fin de chaîne.
import * as THREE from 'three'
import { image } from './passe.js'

export async function chargerTable(url, { taille: N = 48 } = {}) {
  const im = await image(url), c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: N * N, height: N }) : new OffscreenCanvas(N * N, N), x = c.getContext('2d', { willReadFrequently: true })
  x.drawImage(im, 0, 0); im.close?.(); const p = x.getImageData(0, 0, N * N, N).data, d = new Uint8Array(N * N * N * 4)
  for (let b = 0; b < N; b++) for (let v = 0; v < N; v++) d.set(p.subarray((v * N * N + b * N) * 4, (v * N * N + b * N + N) * 4), (b * N * N + v * N) * 4)      // tranches de bleu côte à côte -> cube
  const t = new THREE.Data3DTexture(d, N, N, N); Object.assign(t, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, wrapR: THREE.ClampToEdgeWrapping, unpackAlignment: 1, needsUpdate: true }); return t
}
// versEcran : lumière linéaire exposée -> couleur affichée ; serrer / ouvrir : domaine borné pour lisser les bords sans dentelle autour des zones brûlées
export const COULEURS = ({ taille: N = 48, log2_min: a = -10, log2_max: b = 6.5 } = {}) => /* glsl */`
uniform highp sampler3D tableCouleurs;
vec3 versEcran(vec3 c) { vec3 x = clamp((log2(max(c, vec3(1e-9)) / .18) - (${a.toFixed(4)})) / ${(b - a).toFixed(4)}, 0., 1.); return texture(tableCouleurs, x * ${((N - 1) / N).toFixed(8)} + ${(.5 / N).toFixed(8)}).rgb; }
vec3 serrer(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
vec3 ouvrir(vec3 c) { return c / max(1. - max(c.r, max(c.g, c.b)), 1e-3); }
`
