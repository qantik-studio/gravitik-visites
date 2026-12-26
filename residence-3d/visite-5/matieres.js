// Matières : une seule recette pour tout l'appartement (lumière cuite, relief, reflets), en trois versions.
// pleine : ce que l'on voit ; legere : ce que voient le sol et les sondes, sans reflets dans les reflets ; plus les vitres, les miroirs et le dehors.
import * as THREE from 'three'
import { GRAIN, unie } from './passe.js'

// centroid : au bord d'un triangle, la carte de lumière se lit toujours à l'intérieur de son morceau (sinon des points sombres suivent les coutures)
const SOMMET = /* glsl */`
attribute vec2 uv1; uniform mat3 repere; uniform vec3 bMin[4], bMax[4]; varying vec3 vP, vN; varying vec2 vUv; centroid varying vec2 vUv1; flat varying int vPiece;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize((vec4(normalMatrix * normal, 0.) * viewMatrix).xyz); vUv = (repere * vec3(uv, 1.)).xy; vUv1 = uv1;
  vec3 q = vP + vN * .08;
  #ifdef VITRE
    if (dot(cameraPosition - vP, vN) < 0.) q = vP - vN * .08;
  #endif
  vPiece = 0; float pres = 1e9; for (int i = 0; i < 4; i++) { vec3 e = max(max(bMin[i] - q, q - bMax[i]), 0.); float s = dot(e, e); if (s < pres - 1e-7) { pres = s; vPiece = i; } }
  gl_Position = projectionMatrix * viewMatrix * w;
}`

// reflets par les sondes : un cube par pièce, corrigé de la perspective (la pièce est une boîte), plus net au contact qu'au loin
export const SONDES = /* glsl */`
uniform samplerCube sonde0, sonde1, sonde2, sonde3; uniform vec3 sPos[4]; uniform float etages;
vec3 lireSonde(int i, vec3 d, float l) { return i == 0 ? textureLod(sonde0, d, l).rgb : i == 1 ? textureLod(sonde1, d, l).rgb : i == 2 ? textureLod(sonde2, d, l).rgb : textureLod(sonde3, d, l).rgb; }
vec3 reflet(int i, vec3 p, vec3 r, float rug) {
  vec3 q = 1. / (r + vec3(equal(r, vec3(0.))) * 1e-5), m = max((bMax[i] - p) * q, (bMin[i] - p) * q); float d = max(min(min(m.x, m.y), m.z), .02);
  vec3 v = p + r * d - sPos[i]; return lireSonde(i, v, etages * mix(clamp(rug * d / max(length(v), .1), 0., rug), rug, rug));
}
vec2 fresnel(float rug, float nv) { vec4 r = rug * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; return vec2(-1.04, 1.04) * a + r.zw; }
`
const FRAGMENT = c => /* glsl */`
uniform vec3 base, emission, bMin[4], bMax[4]; uniform vec4 reglage; uniform sampler2D tBase, tOrm, tRelief, atlasLum, atlasDir, ombreSol; uniform vec4 plansol; uniform vec2 forceRelief;
#ifdef JOINT
  uniform sampler2D solDessus;
#endif
 uniform vec3 expo; uniform float filtre, hSol;
varying vec3 vP, vN; varying vec2 vUv; centroid varying vec2 vUv1; flat varying int vPiece;
const vec3 LUM = vec3(.2126, .7152, .0722);
${c.table}${GRAIN}${SONDES}
#ifdef SOL
  uniform sampler2D tSol; uniform mat4 vueSol; uniform float solPlan, vernis; uniform vec4 soleil;
#endif
vec4 finir(vec3 c, float a) {
  if (vPiece == 3) c *= filtre;
  #ifdef LEGERE
    return vec4(min(c, vec3(60.)), max(vP.y - hSol, 0.));
  #elif defined(HDR)
    return vec4(serrer(c * expo), a);
  #else
    return vec4(versEcran(c * expo) + (grain(gl_FragCoord.xy) - .5) / 255., a);
  #endif
}
void main() {
  vec4 t = texture2D(tBase, vUv); vec3 alb = base * t.rgb, N = normalize(vN); float a = t.a * reglage.w;
  #ifdef COUPE
    #ifdef LEGERE
      if (a < COUPE) discard;
    #else
      a = clamp((a - COUPE) / max(fwidth(a), 1e-4) + .5, 0., 1.); if (a < .02) discard;
    #endif
  #endif
  #ifdef DOUBLE
    if (!gl_FrontFacing) N = -N;
  #endif
  #ifdef SANS_ATLAS
    vec3 E = lireSonde(vPiece, N, etages);
  #else
    vec3 E = texture2D(atlasLum, vUv1).rgb;
  #endif
  #ifdef JOINT
    E = mix(texture2D(solDessus, (vP.xz - plansol.xy) * plansol.zw).rgb * .75, E, JOINT < .5 ? smoothstep(.6, .95, N.y) : 0.);      // chant d'une lame, fond d'un joint
  #endif
  #ifdef OMBRES
    E *= texture2D(ombreSol, (vP.xz - plansol.xy) * plansol.zw).r;
  #endif
  #ifdef LEGERE
    gl_FragColor = finir(alb * E + emission, 1.);
  #else
  #ifndef SANS_ATLAS
    vec4 d = texture2D(atlasDir, vUv1); vec3 D = d.rgb / max(d.a, 1e-6);
  #endif
  vec3 V = normalize(cameraPosition - vP), n = N; vec4 o = texture2D(tOrm, vUv); float rug = o.g * reglage.x;
  #ifdef METAL
    float metal = 1.;
  #else
    float metal = o.b * reglage.y;
  #endif
  #ifdef SOL
    rug *= mix(1., LISSE, vernis);
  #endif
  rug = clamp(rug, .035, 1.);
  #ifdef RELIEF
    vec3 m = texture2D(tRelief, vUv).xyz * 2. - 1.; float l = length(m); m.xy *= forceRelief;
    vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vUv), uy = dFdy(vUv); vec3 px = cross(dy, N), py = cross(N, dx), T = px * ux.x + py * uy.x, B = px * ux.y + py * uy.y; float k = max(dot(T, T), dot(B, B));
    if (k > 0.) { k = inversesqrt(k); n = normalize(T * k * m.x + B * k * m.y + N * m.z); }
    rug = min(1., sqrt(sqrt(rug * rug * rug * rug + clamp(1. - l, 0., .25) * .5)));      // au loin, le relief trop fin pour l'écran devient de la rugosité : pas de scintillement
    #ifndef SANS_ATLAS
      E *= clamp((.35 + max(dot(n, D), 0.)) / (.35 + max(dot(N, D), 0.)), .45, 1.7);
    #endif
  #endif
  vec3 f0 = mix(vec3(.04), alb, metal), R = reflect(-V, n); R = normalize(R + N * max(0., .02 - dot(R, N))); float nv = clamp(dot(n, V), .001, 1.); vec2 ab = fresnel(rug, nv); vec3 S = f0 * ab.x + ab.y;
  #ifdef SOL
    S = mix(S, S * (2. - S), vernis);      // deux couches qui réfléchissent : la matière et son vernis
  #endif
  vec3 r = reflet(vPiece, vP, R, rug); float eS = dot(lireSonde(vPiece, N, etages), LUM), occ = clamp(dot(E, LUM) / max(eS, 1e-5), .06, 1.6 + 2. * metal); r *= mix(1., occ, .3 + .7 * rug) * mix(1., o.r, .7);
  #ifdef SOL
    if (solPlan > 0.) {      // vraie réflexion : on suit le rayon jusqu'à l'objet vu, puis on regarde son image dans la nappe
      vec4 q0 = vueSol * vec4(vP, 1.); vec2 u0 = q0.xy / q0.w * .5 + .5; float h = texture2D(tSol, u0).a; vec3 Rn = reflect(-V, n); Rn.y = max(Rn.y, .015); vec4 q = vueSol * vec4(vP + Rn * min(h / max(V.y, .04), 9.), 1.); vec2 u = q.xy / q.w * .5 + .5;
      r = mix(r, texture2D(tSol, clamp(u, .002, .998)).rgb, solPlan);
    }
    #ifndef SANS_ATLAS
      vec3 H = normalize(V + soleil.xyz); float nh = max(dot(n, H), 0.), al = max(rug * rug, .02), q1 = nh * nh * (al * al - 1.) + 1.;      // éclat du soleil sur le bois, là où le soleil tombe
      r += E * soleil.w * smoothstep(.90, .985, dot(D, soleil.xyz)) * min(al * al / (q1 * q1), 40.) * .25;
    #endif
  #endif
  vec3 c = alb * (1. - metal) * E * (1. - max(S.r, max(S.g, S.b)) * (1. - metal)) + r * S + emission;
  gl_FragColor = finir(c, a);
  #endif
}`
// vitre : à peine un reflet le jour, la pièce entière la nuit ; plus forte en rasant (deux faces de verre).
// Sans image exacte (le jour, ou au niveau 1), le reflet vient de la sonde, adouci : un rideau collé à la vitre y serait étiré en traînées.
const VITRE = c => /* glsl */`
uniform vec3 bMin[4], bMax[4], expo, dehorsClair; uniform float filtre, plan, vitre; uniform sampler2D tPlan; uniform mat4 vuePlan; varying vec3 vP, vN; varying vec2 vUv; centroid varying vec2 vUv1; flat varying int vPiece;
${c.table}${GRAIN}${SONDES}
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); if (dot(N, V) < 0.) N = -N; float f = .04 + .96 * pow(1. - clamp(dot(N, V), 0., 1.), 5.); f = 2. * f / (1. + f);
  vec3 r = reflet(vPiece, vP, reflect(-V, N), .3);
  if (plan > 0.) { vec4 q = vuePlan * vec4(vP, 1.); r = mix(r, texture2D(tPlan, q.xy / q.w * .5 + .5).rgb, plan); }
  float v = vPiece == 1 || vPiece == 2 ? vitre : min(vitre * 2. - .3, 1.); r *= v; float l = dot(r, vec3(.2126, .7152, .0722)); r = mix(vec3(l), r, v) / (1. + 12. * (1. - v) * l * expo.g); if (vPiece == 3) r *= filtre;      // le jour partout, et le soir dans la chambre et la salle de bains : le ciel d'une autre fenêtre ne doit pas se poser en rectangle bleu sur les arbres
  vec3 s = r * f * expo;
  #ifdef HDR
    s = serrer(s); gl_FragColor = vec4(s, 1. - (1. - max(s.r, max(s.g, s.b))) * (1. - f * f));
  #else
    vec3 b = vec3(dot(dehorsClair, vec3(.2126, .7152, .0722))) * expo; s = max(versEcran(b + s) - versEcran(b), 0.); gl_FragColor = vec4(s, f * f);      // fond moyen et neutre : la teinte du reflet reste juste
  #endif
}`
const MIROIR = c => /* glsl */`
uniform vec3 bMin[4], bMax[4], base, expo; uniform float filtre, plan, hSol; uniform sampler2D tPlan; uniform mat4 vuePlan; varying vec3 vP, vN; varying vec2 vUv; centroid varying vec2 vUv1; flat varying int vPiece;
${c.table}${GRAIN}${SONDES}
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
  vec4 q = vuePlan * vec4(vP, 1.); vec2 u = q.xy / q.w * .5 + .5;
  #ifdef LEGERE
    gl_FragColor = vec4(min(reflet(vPiece, vP, reflect(-V, N), 0.) * base, vec3(60.)), max(vP.y - hSol, 0.));      // miroir vu dans un autre reflet : par la sonde
  #elif defined(HDR)
    gl_FragColor = vec4(serrer(plan > 0. ? ouvrir(texture2D(tPlan, u).rgb) * base : reflet(vPiece, vP, reflect(-V, N), 0.) * base * expo), 1.);
  #else
    gl_FragColor = vec4((plan > 0. ? texture2D(tPlan, u).rgb * pow(base, vec3(.45)) : versEcran(reflet(vPiece, vP, reflect(-V, N), 0.) * base * expo)) + (grain(gl_FragCoord.xy) - .5) / 255., 1.);
  #endif
}`
// le dehors : panoramas du jour et de la nuit mélangés, toujours derrière l'appartement, vus à travers le filtre des vitres.
// Le relief (PLACE) remet chaque point du panorama à sa vraie distance : le jardin glisse et grandit quand on marche. La boule, derrière, reste à l'infini pour le ciel et la mer.
const DEHORS_S = /* glsl */`centroid varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 10., 1.); gl_Position = vec4(p.xy, p.w * .999999, p.w); }`
// côté nord, le panorama pris de la terrasse montre vers l'ouest le logement voisin : dans la chambre et la salle de bains, on y prolonge la colline avec un morceau sans cyprès, à la même hauteur
const NORD = '.124'
const RELIEF_S = /* glsl */`      // un pavé par exemplaire : place dans le panorama, côté, genre, distance des quatre coins
attribute vec4 lieu, loin; uniform vec3 yeux[2], champ; uniform float nord; centroid varying vec3 vD, vP;      // centroid : sur un raccord très étiré, une couleur lue hors du triangle ferait un trait
vec3 dir(vec2 p) { float t = (p.x * champ.x - .5) * 6.28318531, f = (.5 - p.y * champ.x * 2.) * 3.14159265, c = cos(f); return vec3(c * cos(t), sin(f), c * sin(t)); }
vec2 point(vec3 v) { v = normalize(v); return vec2(atan(v.z, v.x) * .15915494 + .5, .25 - asin(v.y) * .15915494) / champ.x; }      // l'inverse de dir
const float PRES = 35.;
void main() {
  vec2 q = position.xy; float g = lieu.w, u = (lieu.x + .5 * lieu.z) * champ.x; vec3 o = u >= champ.y && u < champ.z ? yeux[1] : yeux[0];
  if (nord > .5 && u < ${NORD}) { gl_Position = vec4(2., 2., 2., 1.); return; }
  if (g < .5) { float r = q.y < .5 ? (q.x < .5 ? loin.x : loin.y) : (q.x < .5 ? loin.z : loin.w); vD = dir(lieu.xy + q * lieu.z + (q - .5) * .4) * r; vP = o + vD; }      // à peine débordant : aucun jour entre deux pavés
  else {      // raccord entre un objet et le fond qu'il cachait : le fond continue sous l'objet, à sa propre distance et comme dans une glace posée au bord, sur la largeur que la place de la caméra découvre de ce côté
    vec2 p = lieu.xy + (g < 2.5 ? vec2(0., q.x * 2. - .5) : vec2(q.x * 2. - .5, 0.)), s = g < 1.5 ? vec2(1., 0.) : g < 2.5 ? vec2(-1., 0.) : g < 3.5 ? vec2(0., 1.) : vec2(0., -1.); vec3 d = dir(p), c = o - cameraPosition;
    float pres = mix(loin.x, loin.y, q.x), fond = mix(loin.z, loin.w, q.x); if (fond > 1400. && pres > PRES) { gl_Position = vec4(2., 2., 2., 1.); return; }      // cime lointaine sur le ciel : la boule de derrière suffit
    vec2 e = point(c + d * pres) - point(c + d * fond); e.x -= floor(e.x * champ.x + .5) / champ.x; float vide = clamp(-dot(e, s) * 1.15, 0., .08 / champ.x);
    float m = fond > 1400. ? max(3.5, .0032 / champ.x) : 2.6;      // le bout du raccord recouvre aussi le bord flou de l'objet, resté peint sur le fond ; plus large sur le ciel
    vec2 b = p + s * (q.y < .5 ? -1. - vide : m); vP = o + dir(b) * fond * 1.01; vD = fond > 1400. ? dir(vec2(.77, min(b.y * champ.x, .248)) / champ.x) : dir(p + s * (m + (q.y < .5 ? min(vide, .045 / champ.x) : 0.)));      // le ciel a la même couleur tout autour : on le lit au-dessus de la mer, où rien ne le cache
  }
  vec4 p = projectionMatrix * viewMatrix * vec4(vP, 1.); gl_Position = vec4(p.xy, p.w * .999999 - .0005, p.w);      // profondeur : dans l'ordre entre ses propres points, mais toujours au-delà de l'appartement
}`
const DEHORS = c => /* glsl */`
uniform sampler2D jour, nuit; uniform vec3 partJour, partNuit, expo, bMin[4], bMax[4]; uniform vec4 bande; uniform vec2 dMax; uniform float filtre, dessous, hSol, soir, percee, nord; centroid varying vec3 vD; ${c.table}${GRAIN}
#ifdef PLACE
  centroid varying vec3 vP; uniform vec4 coupe;
#endif
vec3 vu(sampler2D t, vec3 d, vec2 b, float pas) { float u = atan(d.z, d.x) * .15915494 + .5, v = .5 - asin(clamp(d.y, -1., 1.)) * .31830989; if (nord > .5 && u < ${NORD}) { u = ${NORD} + .4 - u; v += .018; } v = (v - b.x) / (b.y - b.x); return pow(textureLod(t, vec2(u, clamp(v, .001, .999)), max(0., log2(pas * float(textureSize(t, 0).x)))).rgb, vec3(2.2)); }      // le fichier peut ne contenir qu'une bande de hauteur ; netteté choisie d'après l'angle vu par un point
void main() {
  vec3 d = normalize(vD), c = vec3(0.); float pas = max(length(dFdx(d)), length(dFdy(d))) * .134;
  #ifdef PLACE
    pas = min(pas, .002); vec3 e0 = normalize(vP - cameraPosition); if (dot(coupe, vec4(vP, 1.)) < 0.) discard;      // ce qui est derrière un miroir ne s'y voit pas
  #else
    vec3 e0 = d;
  #endif
  if (partJour.r > 0.) c += vu(jour, d, bande.xy, pas) * partJour * dMax.x;
  if (soir > 0.) {      // ciel du soir : doré à l'horizon, plus vif du côté du soleil, bleu profond au-dessus
    float h = max(e0.y, 0.), e = exp(-h * 4.5), s = pow(max(dot(normalize(e0.xz + 1e-5), vec2(-.7071, .7071)), 0.), 3.) * exp(-h * 7.); c *= mix(vec3(1.), mix(vec3(.80, .86, 1.12), vec3(1.75, 1.10, .62), e) + vec3(1.5, .62, .16) * s, soir * smoothstep(-.03, .06, e0.y));
  }
  if (partNuit.b > 0.) c += vu(nuit, d, bande.zw, pas) * partNuit * dMax.y; c *= filtre;
  #ifdef LEGERE
    if (dessous > 0.) {      // reflet du sol : un rayon qui passe sous un mur ne doit pas ramener le ciel au pied des plinthes
      vec2 s = cameraPosition.xz + e0.xz * (hSol - cameraPosition.y) / max(e0.y, 1e-4); bool dans = false; for (int i = 0; i < 4; i++) dans = dans || all(greaterThan(s, bMin[i].xz)) && all(lessThan(s, bMax[i].xz)); if (!dans) { gl_FragColor = vec4(0.); return; }
    }
    gl_FragColor = vec4(min(c, vec3(60.)), 12.);
  #elif defined(HDR)
    gl_FragColor = vec4(serrer(c * expo), 1.) * (1. - percee);
  #else
    gl_FragColor = vec4(versEcran(c * expo) + (grain(gl_FragCoord.xy) - .5) / 255., 1.) * (1. - percee);
  #endif
}`

// vernis des sols au niveau 2 : la couche du dessus est plus lisse que la matière (part de la rugosité gardée)
export const LISSE = .45
// matières en métal (le plateau de la table basse y est brun foncé, ses pieds orangés)
const METAL = ['table_basse']
// échelle d'un panorama : un nombre pour les deux, ou un par moment de la journée
export const maxDehors = (plan, quand) => { const M = plan.dehors?.max, m = typeof M === 'number' ? M : M?.[quand]; return m > 0 ? m : 1 }

export class Matieres {
  constructor({ plan, table, tableCouleurs, lumiere, ombres, hdr }) {
    Object.assign(this, { plan, lumiere, hdr, objets: [], couleurs: new Map(), parLampe: [] }); this.blanc = unie(255, 255, 255); this.noir = unie(0, 0, 0)
    this.c = { table }; const v3 = n => Array.from({ length: n }, () => new THREE.Vector3()), P = plan.pieces
    const cubes = () => ({ value: null })
    // réglages partagés par toutes les matières : une seule case mémoire, changée une fois par image
    this.u = { tableCouleurs: { value: tableCouleurs }, expo: { value: new THREE.Vector3(1, 1, 1) }, dessous: { value: 0 }, nord: { value: 0 }, percee: { value: 0 }, vitre: { value: 1 }, coupe: { value: new THREE.Vector4(0, 0, 0, 1) }, filtre: { value: plan.dehors?.filtre ?? .55 }, hSol: { value: plan.sol_y ?? 6.115 }, bMin: { value: v3(4) }, bMax: { value: v3(4) }, sPos: { value: v3(4) }, sonde0: cubes(), sonde1: cubes(), sonde2: cubes(), sonde3: cubes(), etages: { value: 5 },
      ombreSol: { value: ombres.carte.texture }, plansol: { value: ombres.lieu }, tSol: { value: this.noir }, vueSol: { value: new THREE.Matrix4() }, solPlan: { value: 0 }, vernis: { value: 0 }, soleil: { value: new THREE.Vector4(-.5087, .6947, .5087, 0) }, dehorsClair: { value: new THREE.Color(0, 0, 0) },
      jour: { value: this.noir }, nuit: { value: this.noir }, partJour: { value: new THREE.Color(1, 1, 1) }, partNuit: { value: new THREE.Color(0, 0, 0) }, dMax: { value: new THREE.Vector2(maxDehors(plan, 'jour'), maxDehors(plan, 'nuit')) }, bande: { value: new THREE.Vector4(0, 1, 0, 1) }, soir: { value: 0 } }
    for (let i = 0; i < 4; i++) { const p = P[i]; if (!p) { this.u.bMin.value[i].setScalar(1e5); this.u.bMax.value[i].setScalar(1e5); continue } this.u.bMin.value[i].fromArray(p.boite[0]); this.u.bMax.value[i].fromArray(p.boite[1]); this.u.sPos.value[i].fromArray(p.sonde) }
  }
  faire(fragment, uniforms, defines, plus, vertexShader = SOMMET) { const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader: fragment(this.c), uniforms, defines, toneMapped: false, ...plus }); m.jumelle = d => this.faire(fragment, uniforms, { ...defines, ...d }, plus, vertexShader); return m }

  // remplace toutes les matières du fichier 3D ; anisotropie : netteté des textures en vue rasante
  convertir(racine, anisotropie = 4) {
    const { plan, u } = this, F = plan.reflets ?? {}, faites = new Map(), images = this.images = new Map(), dans = (l, o) => { for (let p = o; p; p = p.parent) if (l?.includes(p.name)) return p.name; return null }, boite = new THREE.Box3()
    const couleurDe = o => plan.couleurs?.find(c => dans(c.noeuds, o)), lampeDe = o => plan.lumieres.find(l => dans(l.noeuds, o))
    racine.updateMatrixWorld(true)
    racine.traverse(o => {
      if (!o.isMesh) return; const m = o.material, g = o.geometry; let atlas = null; for (let p = o; p && atlas === null; p = p.parent) atlas = p.userData.atlas ?? null; atlas ??= 0
      const grande = dans(F.vitres, o), vitre = grande ?? (/^verre/.test(m.name) ? o.name : null), miroir = dans(F.miroirs, o), sol = dans(F.sols, o), clair = !g.attributes.uv1; boite.setFromObject(o); const bas = boite.max.y < u.hSol.value + .06 && boite.max.y > u.hSol.value - .05, couleur = couleurDe(o), led = /^LED_/.test(m.name) ? plan.lumieres.find(l => m.name.startsWith('LED_' + l.id)) ?? lampeDe(o) : null
      const obj = { maille: o, atlas, boite: boite.clone(), nom: o.name, sol, vitre, grande, miroir }, cle = [m.uuid, atlas, vitre, miroir, !!sol, bas, clair, couleur && couleur.nom + dans(couleur.noeuds, o)].join(); this.objets.push(obj)
      let p = faites.get(cle)
      if (!p) {
        const plan1 = { plan: { value: 0 }, tPlan: { value: this.noir }, vuePlan: { value: new THREE.Matrix4() } }
        if (vitre) p = { pleine: this.faire(VITRE, { ...u, ...plan1 }, { VITRE: 1 }, { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), legere: null }
        else if (miroir) { const v = { ...u, ...plan1, base: { value: m.metalness > .5 ? m.color.clone() : new THREE.Color(.93, .94, .94) } }; p = { pleine: this.faire(MIROIR, v, {}, {}), legere: this.faire(MIROIR, v, { LEGERE: 1 }, {}) } }
        else {
          const tx = [m.map, m.metalnessMap ?? m.roughnessMap, m.normalMap]; for (const t of tx) if (t) { t.anisotropy = anisotropie; t.updateMatrix() } images.set(m.name, tx)
          const uni = { ...u, base: { value: m.color.clone() }, reglage: { value: new THREE.Vector4(m.roughness, m.metalness, 1, m.opacity) }, emission: { value: new THREE.Color(0, 0, 0) }, tBase: { value: tx[0] ?? this.blanc }, tOrm: { value: tx[1] ?? this.blanc }, tRelief: { value: tx[2] }, forceRelief: { value: m.normalScale.clone() }, repere: { value: (tx[0] ?? tx[2] ?? tx[1])?.matrix.clone() ?? new THREE.Matrix3() }, atlasLum: { value: null }, atlasDir: { value: null }, solDessus: { value: this.noir } }
          const d = {}; if (tx[2]) d.RELIEF = 1; if (sol) { d.SOL = 1; d.LISSE = LISSE.toFixed(3); d.JOINT = /palette/.test(m.name) ? '1.' : '0.' } if (bas && !m.transparent) d.OMBRES = 1; if (METAL.includes(m.name)) d.METAL = 1; if (clair) d.SANS_ATLAS = 1; if (m.alphaTest > 0) d.COUPE = m.alphaTest.toFixed(3); if (m.side === THREE.DoubleSide) d.DOUBLE = 1
          const etat = { side: m.side }; const voile = m.transparent && !(m.alphaTest > 0)
          p = { pleine: this.faire(FRAGMENT, uni, d, { ...etat, transparent: voile, depthWrite: !voile, alphaToCoverage: m.alphaTest > 0 }), legere: this.faire(FRAGMENT, uni, { ...(({ RELIEF, SOL, LISSE, METAL, ...q }) => q)(d), LEGERE: 1 }, { ...etat, blending: THREE.NoBlending }), uni, source: m, atlas, voile }
          const e = Math.max(m.emissive.r, m.emissive.g, m.emissive.b) * (m.emissiveIntensity ?? 1)
          if (led) { this.parLampe.push({ id: led.id, uni, force: ({ bains: 6, reglette: 6, suspension: 4 }[led.id] ?? 2.5) * (e > 0 ? e : 1) }) } else if (e > 0) uni.emission.value.copy(m.emissive).multiplyScalar(m.emissiveIntensity ?? 1)
          if (couleur) { const l = this.couleurs.get(couleur.nom) ?? []; l.push({ uni, base: m.color.clone(), noeud: dans(couleur.noeuds, o), ref: couleur.choix[0].rgb }); this.couleurs.set(couleur.nom, l) }
        }
        p.pleine.name = m.name; faites.set(cle, p)
      }
      Object.assign(obj, p); if (vitre || miroir) { obj.pleine = p.pleine; obj.plan1 = p.pleine.uniforms }
      o.material = p.pleine; o.userData.matiere = m.name; obj.visible = true
    })
    // un nœud coloré peut avoir plusieurs matières (tissu, pieds en bois) : seule celle de la couleur d'origine change
    for (const l of this.couleurs.values()) for (const n of new Set(l.map(x => x.noeud))) { const du = l.filter(x => x.noeud === n), e = x => Math.hypot(x.base.r - x.ref[0], x.base.g - x.ref[1], x.base.b - x.ref[2]), min = Math.min(...du.map(e)); if (du.length > 1 && min < .08) for (const x of du) if (e(x) > min + .05) l.splice(l.indexOf(x), 1) }
    return this.objets
  }
  // les images seules d'un autre fichier 3D (même géométrie, mêmes matières), réglées comme celles d'ici
  async lireImages(b) {
    const n = new DataView(b).getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, n))), faites = new Map(), sortie = new Map()
    const lire = async (info, modele) => {
      if (!info || !modele) return null; const t = J.textures[info.index], i = t.extensions?.EXT_texture_webp?.source ?? t.source; if (faites.has(i)) return faites.get(i)
      const f = (async () => { const v = J.bufferViews[J.images[i].bufferView], im = await createImageBitmap(new Blob([new Uint8Array(b, 28 + n + (v.byteOffset ?? 0), v.byteLength)], { type: J.images[i].mimeType }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), x = new THREE.Texture(im); for (const k of ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'colorSpace', 'generateMipmaps']) x[k] = modele[k]; x.flipY = false; x.needsUpdate = true; return x })(); faites.set(i, f); return f
    }
    for (const m of J.materials) { const p = m.pbrMetallicRoughness ?? {}, d = this.images.get(m.name); if (d) sortie.set(m.name, await Promise.all([lire(p.baseColorTexture, d[0]), lire(p.metallicRoughnessTexture, d[1]), lire(m.normalTexture, d[2])])) } return sortie
  }
  habiller(images) { for (const o of this.objets) { const t = o.uni && images.get(o.source.name); if (!t) continue; o.uni.tBase.value = t[0] ?? this.blanc; o.uni.tOrm.value = t[1] ?? this.blanc; if (t[2]) o.uni.tRelief.value = t[2] } }
  brancher() { for (const o of this.objets) if (o.uni) { const a = this.lumiere.atlas.get(o.atlas) ?? this.lumiere.liste[0]; o.uni.atlasLum.value = a?.lum.texture ?? this.noir; o.uni.atlasDir.value = a?.dir.texture ?? this.noir; o.uni.solDessus.value = this.lumiere.sols?.carte.texture ?? this.noir } }
  relief(formes) {      // le même panorama posé sur son relief, dessiné juste avant la boule ; formes : pavés fins pour l'œil, légers pour les reflets
    const F = this.plan.dehors.relief, yeux = { value: F.yeux.map(y => new THREE.Vector3(...y)) }, f = (defs, g) => this.faire(DEHORS, { ...this.u, yeux, champ: { value: new THREE.Vector3(1 / g.large, F.de, F.a) } }, { PLACE: 1, ...defs }, { side: THREE.DoubleSide }, RELIEF_S), o = new THREE.Mesh(formes.pleine, null); o.frustumCulled = false; o.renderOrder = .5; o.userData.decor = true; o.name = 'RELIEF'
    const obj = { maille: o, pleine: f({}, formes.pleine), legere: f({ LEGERE: 1 }, formes.legere), formes, visible: true, nom: 'RELIEF', atlas: -1, boite: new THREE.Box3() }; o.material = obj.pleine; this.objets.push(obj); return o
  }
  dome() {      // le panorama, dessiné après tout ce qui est opaque
    const g = new THREE.BoxGeometry(2, 2, 2), f = defs => this.faire(DEHORS, this.u, defs, { side: THREE.DoubleSide, depthWrite: false }, DEHORS_S), o = new THREE.Mesh(g, null); o.frustumCulled = false; o.renderOrder = 1; o.userData.decor = true; o.name = 'DEHORS'
    const obj = { maille: o, pleine: f({}), legere: f({ LEGERE: 1 }), visible: true, nom: 'DEHORS', atlas: -1 }; o.material = obj.pleine; this.objets.push(obj); return o
  }
  // chaque matière pleine existe en deux sorties (directe à l'écran, ou grande image du niveau 2) : on passe de l'une à l'autre sans rien recompiler
  sortie(hdr) { for (const o of this.objets) { const m = o.pleine; if (!m) continue; const s = m.sorties ??= [m, null]; if (!s[+hdr]) { s[+hdr] = m.jumelle({ HDR: 1 }); s[+hdr].name = m.name; s[+hdr].sorties = s } o.pleine = s[+hdr] } this.hdr = hdr }
  passer(version) { for (const o of this.objets) { const m = o[version]; o.maille.visible = o.visible && !!m; if (m) o.maille.material = m; if (o.formes) o.maille.geometry = o.formes[version] } }
  lampes() { for (const l of this.parLampe) { const e = this.lumiere.source(l.id).eclat; l.uni.emission.value.copy(e).multiplyScalar(l.force) } }
  fermer() { for (const o of this.objets) { o.pleine?.sorties?.forEach(m => m?.dispose()); o.pleine?.dispose(); o.legere?.dispose(); if (o.formes) Object.values(o.formes).forEach(g => g.dispose()) } [this.blanc, this.noir].forEach(t => t.dispose()) }
}
