// Se déplacer dans l'appartement : regarder, marcher, aller où l'on touche, sans jamais traverser un mur, un meuble ou une porte fermée.
// Les calculs (Sol, Marcheur) ne dépendent ni de la page ni de three.js : ils s'essaient tels quels dans node.
// Vu de dessus, en mètres : x vers l'est, z vers le sud. cap = angle du regard autour de la verticale (0 = nord), penche = regard vers le haut ou le bas.
export const RAYON = .22                                                 // place que prend le visiteur autour de lui
const AISE = .55, TOUR = 2 * Math.PI                                      // un trajet préfère passer à plus de 55 cm des obstacles
const borne = (v, a, b) => Math.min(b, Math.max(a, v)), lisse = t => (t = borne(t, 0, 1)) * t * (3 - 2 * t), vers = (dt, t) => 1 - Math.exp(-dt / t)      // vers : part du chemin faite en dt, quel que soit le nombre d'images par seconde
export const ecart = a => a - TOUR * Math.round(a / TOUR)                // angle ramené entre -180 et 180 degrés

// ---------------------------------------------------------------- le sol : murs et meubles fixes (image), portes et meubles mobiles (rectangles)

// carré de la distance, en cases, à la case marquée la plus proche (Felzenszwalb, exact)
function distances(marque, w, h) {
  const d = Float64Array.from(marque, m => m ? 0 : 1e12), n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
  const ligne = (o, p, n) => {
    for (let q = 0; q < n; q++) f[q] = d[o + q * p]
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity
    for (let q = 1; q < n; q++) { let s; for (;; k--) { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k])); if (s > z[k]) break } v[++k] = q; z[k] = s; z[k + 1] = Infinity }
    for (let q = 0, i = 0; q < n; q++) { while (z[i + 1] < q) i++; d[o + q * p] = (q - v[i]) ** 2 + f[v[i]] }
  }
  for (let i = 0; i < w; i++) ligne(i, w, h)
  for (let j = 0; j < h; j++) ligne(j * w, 1, w)
  return d
}

// rectangle posé au sol : centre x z, demi-côtés a b, tourné de rot autour de la verticale
export const rectangle = (x, z, a, b, rot = 0) => ({ x, z, a, b, rot, c: Math.cos(rot), s: Math.sin(rot) })
export function distRect(r, x, z) {                                       // négative dedans
  const dx = x - r.x, dz = z - r.z, u = Math.abs(dx * r.c - dz * r.s) - r.a, v = Math.abs(dx * r.s + dz * r.c) - r.b
  return u > 0 && v > 0 ? Math.sqrt(u * u + v * v) : Math.max(u, v)
}

export class Sol {
  constructor({ libre, w, h, pas, origine }) {                            // libre : une case par pixel, 1 = on peut y poser le pied
    Object.assign(this, { w, h, pas, x0: origine[0], z0: origine[1], rects: new Map(), change: true, champ: new Float32Array(w * h), fixe: new Float32Array(w * h) })
    const loin = distances(libre.map(v => !v), w, h), dedans = distances(libre, w, h)
    for (let i = 0; i < w * h; i++) this.fixe[i] = pas * (libre[i] ? Math.sqrt(loin[i]) - .5 : .5 - Math.sqrt(dedans[i]))
  }
  pose(nom, r) { r ? this.rects.set(nom, r) : this.rects.delete(nom); this.change = true }
  mur(x, z) {                                                             // distance au mur ou au meuble fixe le plus proche, lissée entre les cases
    const u = (x - this.x0) / this.pas - .5, v = (z - this.z0) / this.pas - .5, i = Math.floor(u), j = Math.floor(v), { w, fixe: f } = this
    if (i < 0 || j < 0 || i > w - 2 || j > this.h - 2) return -1
    const a = u - i, b = v - j, o = j * w + i
    return (f[o] * (1 - a) + f[o + 1] * a) * (1 - b) + (f[o + w] * (1 - a) + f[o + w + 1] * a) * b
  }
  distance(x, z) { let d = this.mur(x, z); for (const r of this.rects.values()) d = Math.min(d, distRect(r, x, z)); return d }
  fuite(x, z) {                                                           // direction qui éloigne de l'obstacle le plus proche
    const e = .015, gx = this.distance(x + e, z) - this.distance(x - e, z), gz = this.distance(x, z + e) - this.distance(x, z - e), n = Math.hypot(gx, gz)
    return n > 1e-9 ? [gx / n, gz / n] : [0, 0]
  }
  sortir(x, z, r = RAYON, max = .5) {                                     // place libre la plus proche en suivant la pente, ou null
    for (let k = 0, fait = 0; k < 24; k++) { const d = this.distance(x, z); if (d >= r - 1e-4) return [x, z]; const [gx, gz] = this.fuite(x, z), p = Math.min(r - d + 1e-3, .06); x += gx * p; z += gz * p; if ((fait += p) > max || (!gx && !gz)) return null }
    return null
  }
  #aJour() {                                                              // distances au centre des cases, portes et meubles compris
    if (!this.change) return this.champ
    const { w, h, pas, champ } = this; champ.set(this.fixe); this.change = false
    for (const r of this.rects.values()) {
      const m = r.a + r.b + AISE, i0 = Math.max(0, Math.floor((r.x - m - this.x0) / pas)), i1 = Math.min(w - 1, Math.ceil((r.x + m - this.x0) / pas)), j0 = Math.max(0, Math.floor((r.z - m - this.z0) / pas)), j1 = Math.min(h - 1, Math.ceil((r.z + m - this.z0) / pas))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = j * w + i, d = distRect(r, this.x0 + (i + .5) * pas, this.z0 + (j + .5) * pas); if (d < champ[o]) champ[o] = d }
    }
    return champ
  }
  // case libre la plus proche, en restant du même côté du mur si possible
  #caseLibre(x, z, r) {
    const { w, h, pas } = this, c = this.#aJour(), i = Math.floor((x - this.x0) / pas), j = Math.floor((z - this.z0) / pas); let mieux = -1, m = Infinity
    for (let R = 0; R < Math.max(w, h) && (mieux < 0 || R * pas < m + pas); R++) for (let b = j - R; b <= j + R; b++) for (let a = i - R; a <= i + R; a += Math.abs(b - j) === R ? 1 : Math.max(1, 2 * R)) {
      if (a < 0 || b < 0 || a >= w || b >= h || c[b * w + a] < r) continue
      const d = Math.hypot(this.x0 + (a + .5) * pas - x, this.z0 + (b + .5) * pas - z); if (d < m) { m = d; mieux = b * w + a }
    }
    return mieux
  }
  libreDepuis(ax, az, bx, bz, r) {                                        // peut-on aller tout droit de a à b en gardant r de marge ?
    const l = Math.hypot(bx - ax, bz - az), c = this.#aJour(), { w, h, pas, x0, z0 } = this, g = Math.max(1, Math.ceil(l / pas)), n = Math.max(1, Math.ceil(l / .025))
    for (let k = 0; k <= g; k++) { const i = Math.floor((ax + (bx - ax) * k / g - x0) / pas), j = Math.floor((az + (bz - az) * k / g - z0) / pas); if (i < 0 || j < 0 || i >= w || j >= h || c[j * w + i] < r - .036) return false }      // premier tri, très rapide, sur les cases
    for (let k = 0; k <= n; k++) if (this.distance(ax + (bx - ax) * k / n, az + (bz - az) * k / n) < r) return false
    return true
  }
  // Trajet de a vers b qui contourne tout (A*), ou jusqu'au point accessible le plus proche de b. Renvoie une suite de points, ou null.
  // Il demande 1,4 cm de plus que la place du visiteur : on ne promet jamais un recoin où l'on resterait coincé à l'entrée.
  chemin(ax, az, bx, bz) {
    const { w, h, pas, x0, z0 } = this, c = this.#aJour(), r = RAYON + .014, depart = this.#caseLibre(ax, az, r); if (depart < 0) return null
    const X = o => x0 + (o % w + .5) * pas, Z = o => z0 + (Math.floor(o / w) + .5) * pas, but = Math.floor((bz - z0) / pas) * w + Math.floor((bx - x0) / pas)
    const g = new Float32Array(w * h).fill(Infinity), f = new Float32Array(w * h), avant = new Int32Array(w * h).fill(-1), vu = new Uint8Array(w * h), tas = [depart]
    const monte = i => { const o = tas[i]; for (; i; ) { const p = (i - 1) >> 1; if (f[tas[p]] <= f[o]) break; tas[i] = tas[p]; i = p } tas[i] = o }
    const tire = () => { const o = tas[0], q = tas.pop(); if (tas.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= tas.length) break; if (k + 1 < tas.length && f[tas[k + 1]] < f[tas[k]]) k++; if (f[tas[k]] >= f[q]) break; tas[i] = tas[k]; i = k } tas[i] = q } return o }
    let fin = depart, m = Infinity; g[depart] = 0
    while (tas.length) {
      const o = tire(); if (vu[o]) continue; vu[o] = 1
      const ex = X(o) - bx, ez = Z(o) - bz, d = Math.sqrt(ex * ex + ez * ez); if (d < m) { m = d; fin = o } if (o === but) break
      const i = o % w, j = (o - i) / w
      for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
        const q = o + b * w + a; if ((!a && !b) || i + a < 0 || i + a >= w || j + b < 0 || j + b >= h || vu[q] || c[q] < r) continue
        const serre = Math.max(0, 1 - c[q] / AISE), t = g[o] + pas * (a && b ? Math.SQRT2 : 1) * (1 + 3 * serre * serre)
        if (t < g[q]) { const ex = X(q) - bx, ez = Z(q) - bz; g[q] = t; avant[q] = o; f[q] = t + Math.sqrt(ex * ex + ez * ez); tas.push(q); monte(tas.length - 1) }
      }
    }
    const pts = []; for (let o = fin; o >= 0; o = avant[o]) pts.unshift([X(o), Z(o)])
    if (fin === but && this.distance(bx, bz) >= RAYON) pts[pts.length - 1] = [bx, bz]
    pts[0] = [ax, az]; if (pts.length < 2) pts.push(m < .3 && this.distance(bx, bz) >= RAYON ? [bx, bz] : [X(fin), Z(fin)])
    return this.#adoucir(pts)
  }
  #adoucir(pts) {                                                         // tire le fil tout droit quand c'est possible, puis arrondit les virages sans s'approcher des murs
    const s = [pts[0]]; for (let i = 0; i < pts.length - 1; ) { let k = pts.length - 1; while (k > i + 1 && !(this.libreDepuis(...pts[i], ...pts[k], RAYON + .1) || (k - i < 24 && this.libreDepuis(...pts[i], ...pts[k], RAYON + .01)))) k--; s.push(pts[k]); i = k }
    const p = []; for (let i = 0; i + 1 < s.length; i++) { const n = Math.max(1, Math.round(Math.hypot(s[i + 1][0] - s[i][0], s[i + 1][1] - s[i][1]) / .1)); for (let k = 0; k < n; k++) p.push([s[i][0] + (s[i + 1][0] - s[i][0]) * k / n, s[i][1] + (s[i + 1][1] - s[i][1]) * k / n]) } p.push([...s[s.length - 1]])
    for (let t = 0; t < 40; t++) for (let i = 1; i + 1 < p.length; i++) {
      let x = p[i][0] + .5 * ((p[i - 1][0] + p[i + 1][0]) / 2 - p[i][0]), z = p[i][1] + .5 * ((p[i - 1][1] + p[i + 1][1]) / 2 - p[i][1]); const d = this.distance(x, z), v = RAYON + .1
      if (d < v) { const [gx, gz] = this.fuite(x, z), e = Math.min(.02, v - d); x += gx * e; z += gz * e }
      if (this.distance(x, z) >= Math.min(RAYON + .01, this.distance(...p[i]))) p[i] = [x, z]
    }
    return p
  }
}

// ---------------------------------------------------------------- le visiteur : position, vitesse, regard

export class Marcheur {
  constructor(sol, { x, z, cap = 0, penche = 0, calme = false }) {
    Object.assign(this, { sol, x, z, vx: 0, vz: 0, cap, penche, vCap: 0, vPenche: 0, capVu: cap, pencheVu: penche, calme, route: null, molette: 0, devant: () => 9, ordre: { avant: 0, cote: 0, tourne: 0, leve: 0, vite: false }, bloque: 0 })
    const p = sol.sortir(x, z, RAYON, 2); if (p) [this.x, this.z] = p
  }
  get bouge() { return !!this.route || Math.hypot(this.vx, this.vz) > .004 || Math.abs(this.molette) > .004 || Math.abs(this.vCap) + Math.abs(this.vPenche) > .002 || Math.abs(this.cap - this.capVu) + Math.abs(this.penche - this.pencheVu) > 2e-4 || !!(this.ordre.avant || this.ordre.cote || this.ordre.tourne || this.ordre.leve) }
  regarder(dCap, dPenche) { this.cap += dCap; this.penche = borne(this.penche + dPenche, -1.2, 1.1); this.vCap = this.vPenche = 0; if (this.route) this.route.libre = true }      // le visiteur choisit où il regarde : la marche ne tourne plus sa tête
  lancer(vCap, vPenche) { if (!this.calme) { this.vCap = borne(vCap, -5, 5); this.vPenche = borne(vPenche, -2.5, 2.5) } }
  avancer(m) { this.arreter(); this.molette = borne(this.molette + m, -1.8, 1.8) }
  arreter() { this.route = null }
  aller(x, z) {                                                           // renvoie l'arrivée réelle, ou null s'il n'y a rien à parcourir
    if (this.sol.distance(x, z) < .5) [x, z] = this.sol.sortir(x, z, .5, .3) ?? [x, z]      // au pied d'un mur, on s'arrête à une distance confortable : jamais le nez dessus
    const pts = this.sol.chemin(this.x, this.z, x, z); this.molette = 0; if (!pts) return null
    const l = [0]; for (let i = 1; i < pts.length; i++) l.push(l[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    let L = l[l.length - 1]; const r = { pts, l }
    if (L > .5) {                                                         // face à un mur ou dans un coin, on s'arrête un peu avant : on doit voir à 90 cm devant soi. Le trajet perd 60 cm au plus.
      const [ax, az] = this.#point(L - .5, r), [bx, bz] = pts[pts.length - 1], k = Math.hypot(bx - ax, bz - az) || 1, vue = c => this.devant(...this.#point(L - c, r), (bx - ax) / k, (bz - az) / k); let loin = vue(0), coupe = 0
      for (let c = .1; loin < .9 && c <= Math.min(.6, L - .3); c += .1) { const v = vue(c); if (v > loin) { loin = v; coupe = c } }
      if (coupe) { const p = this.#point(L -= coupe, r); while (l.length > 2 && l[l.length - 2] >= L) { l.pop(); pts.pop() } l[l.length - 1] = L; pts[pts.length - 1] = p }
    }
    if (L < .08) return null
    this.route = { pts, l, L, s: 0, tour: 0, etroit: pts.map(([x, z]) => borne((.62 - this.sol.distance(x, z)) / .2, 0, 1)), but: [x, z], vmax: borne(.95 + .33 * L, 1.15, 2.3), elan: Math.hypot(this.vx, this.vz) + .1, libre: false, mieux: Infinity, attente: 0, essais: 0 }; const [fx, fz] = pts[pts.length - 1]; return { x: fx, z: fz, longueur: L }
  }
  sauter(x, z) { const p = this.sol.chemin(this.x, this.z, x, z)?.at(-1); this.arreter(); this.vx = this.vz = this.molette = 0; if (p) [this.x, this.z] = p; return p }      // sans mouvement, pour qui préfère éviter les animations
  #point(s, { pts, l } = this.route) { let i = 1; while (i < l.length - 1 && l[i] < s) i++; const t = borne((s - l[i - 1]) / (l[i] - l[i - 1] || 1), 0, 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t] }

  maj(dt) { dt = Math.min(dt, .12); const n = Math.max(1, Math.ceil(dt / .0125)), avant = [this.x, this.z, this.capVu, this.pencheVu]; for (let k = 0; k < n; k++) this.#pas(dt / n); return [this.x, this.z, this.capVu, this.pencheVu].some((v, i) => Math.abs(v - avant[i]) > 1e-6) }
  #pas(dt) {
    const o = this.ordre; let ux = 0, uz = 0, t = .16                     // vitesse voulue, et temps pour l'atteindre
    if (o.avant || o.cote || o.tourne) { if (o.avant || o.cote) this.arreter(); this.molette = 0 }
    const s = Math.sin(this.capVu), c = Math.cos(this.capVu), v = o.vite ? 2.7 : 1.65, av = o.avant * v + borne(this.molette * 5.5, -2.4, 2.4), co = o.cote * v * .85, k = Math.max(1, Math.hypot(o.avant, o.cote))
    ux = (-s * av + c * co) / k; uz = (-c * av - s * co) / k
    if (!o.avant && !o.cote) t = .2
    if (this.route) { [ux, uz] = this.#suivre(dt); t = .13 }
    const a = vers(dt, t); this.vx += (ux - this.vx) * a; this.vz += (uz - this.vz) * a
    if (!ux && !uz && Math.hypot(this.vx, this.vz) < .004) this.vx = this.vz = 0
    const px = this.x, pz = this.z; this.#glisser(dt)
    if (this.molette) {                                                   // distance qui reste à faire ; contre un mur, elle se vide quand même
      const fait = -s * (this.x - px) - c * (this.z - pz), signe = Math.sign(this.molette), reste = Math.abs(this.molette) - Math.max(signe * fait, .3 * Math.min(2.4, 5.5 * Math.abs(this.molette)) * dt); this.molette = reste > .004 ? signe * reste : 0 }
    // regard : élan après le geste, touches, puis un léger lissage qui efface les saccades du doigt
    this.cap += (this.vCap + o.tourne * 1.75) * dt; this.penche = borne(this.penche + (this.vPenche + o.leve * 1.1) * dt, -1.2, 1.1); const e = Math.exp(-dt / .26); this.vCap *= e; this.vPenche *= e; if (Math.abs(this.vCap) + Math.abs(this.vPenche) < .002) this.vCap = this.vPenche = 0
    const l = this.calme ? 1 : vers(dt, o.tourne || o.leve ? .11 : .045); this.capVu += (this.cap - this.capVu) * l; this.pencheVu += (this.penche - this.pencheVu) * l
  }
  // avance par pas de 2 cm au plus ; contre un obstacle, repousse vers le côté libre : on glisse le long
  #glisser(dt) {
    const dx = this.vx * dt, dz = this.vz * dt, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / .02)), x0 = this.x, z0 = this.z; let touche = false
    if (this.sol.distance(x0, z0) < RAYON - .002) this.degager(.03)        // quelque chose est venu sur nous (porte, meuble)
    for (let k = 0; k < n && L; k++) {
      const x = this.x + dx / n, z = this.z + dz / n; if (this.sol.distance(x, z) >= RAYON) { this.x = x; this.z = z; continue }
      touche = true; const p = this.sol.sortir(x, z, RAYON, .1); if (!p || Math.hypot(p[0] - this.x, p[1] - this.z) > .045) break; [this.x, this.z] = p
    }
    if (touche) { this.vx = (this.x - x0) / dt; this.vz = (this.z - z0) / dt }      // l'élan perdu contre le mur est perdu
  }
  // Une porte ou un meuble empiète sur nous : on recule doucement. Vrai si la place est libre ensuite.
  degager(pas = .06) {
    const p = this.sol.sortir(this.x, this.z, RAYON, .7); if (!p) return false
    const d = Math.hypot(p[0] - this.x, p[1] - this.z), f = Math.min(1, pas / (d || 1)); this.x += (p[0] - this.x) * f; this.z += (p[1] - this.z) * f; return this.sol.distance(this.x, this.z) > RAYON - .05
  }
  #suivre(dt) {
    const r = this.route, a0 = r.s; let m = Infinity
    for (const [de, a, p] of [[0, .5, .05], [-.04, .04, .008]]) for (let q = Math.max(a0, r.s + de), b = Math.min(r.L, r.s + a); q <= b; q += p) { const [x, z] = this.#point(q), d = Math.hypot(x - this.x, z - this.z); if (d < m) { m = d; r.s = q } }
    const [fx, fz] = r.pts[r.pts.length - 1], reste = Math.max(r.L - r.s, Math.hypot(fx - this.x, fz - this.z)); if (reste < r.mieux - .01) { r.mieux = reste; r.attente = 0 } else r.attente += dt
    if (reste < .015 || (reste < .06 && r.attente > .4)) { if (r.tour) this.lancer(r.tour, 0); this.route = null; return [0, 0] }
    if (r.attente > .8) { if (r.essais++ > 1) { this.route = null; return [0, 0] } const q = this.sol.chemin(this.x, this.z, ...r.but); if (!q) { this.route = null; return [0, 0] } const { libre, essais, but } = r; if (this.aller(...but)) Object.assign(this.route, { libre, essais }); return [0, 0] }      // gêné en route : nouveau trajet, deux fois au plus
    let etroit = 0; for (let i = 0; i < r.l.length; i++) if (r.l[i] > r.s - .25 && r.l[i] < r.s + 1.3) etroit = Math.max(etroit, r.etroit[i])      // 1 devant une porte, 0 en pleine pièce
    const [x, z] = this.#point(Math.min(r.L, r.s + .3)), dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz) || 1, [lx, lz] = this.#point(Math.min(r.L, r.s + .75)), auto = !r.libre && !this.calme
    let vu, e = 0; if (auto) { for (const q of [1.9, 1.4, .9, .6]) { vu = this.#point(Math.min(r.L, r.s + q)); if (this.sol.libreDepuis(this.x, this.z, ...vu, .04)) break } if (Math.hypot(vu[0] - this.x, vu[1] - this.z) < .5) vu = null }      // le point le plus loin que l'on voit sur le trajet ; tout près du but, plus besoin de se tourner
    const vir = Math.hypot(lx - x, lz - z) > .1 ? ((lx - x) * dx + (lz - z) * dz) / d / Math.hypot(lx - x, lz - z) : 1, face = vu ? Math.abs(ecart(Math.atan2(-dx, -dz) - this.capVu)) : 0      // face : angle entre le regard et le pas
    const vit = Math.min(r.elan += 3.4 * dt, r.vmax * (.6 + .4 * Math.max(0, vir)), Math.sqrt(2.6 * reste), 3 * reste + .04) * (1 - .75 * lisse((face - .75 + .35 * etroit) / .8))      // départ progressif, plus lent dans les virages, freinage doux à l'arrivée ; on se tourne d'abord, on marche ensuite
    if (auto) {                                                          // le regard reste libre de 34° en pleine pièce, et se met bien en face devant une porte
      if (vu) e = ecart(Math.atan2(this.x - vu[0], this.z - vu[1]) - this.cap); const trop = Math.max(0, Math.abs(e) - .6 + .5 * etroit)
      r.tour += borne(Math.sign(e) * Math.min(1.6, Math.sqrt(6 * trop), 3.2 * trop) - r.tour, -6.5 * dt, 6.5 * dt); this.cap += r.tour * dt      // la tête part et s'arrête en douceur, 92° par seconde au plus
      if (this.penche < -.16 && r.L > 1) this.penche += (-.16 - this.penche) * vers(dt, .8)      // et se relève du sol
    }
    return [dx / d * vit, dz / d * vit]
  }
}

// ---------------------------------------------------------------- la page : souris, doigts, clavier, champ de vision

// Champ de vision vertical, en degrés, pour un écran de proportions a (largeur / hauteur). Écran couché : 56° en hauteur, 84° en largeur au plus
// (objectif de photographe d'intérieur). Écran debout : 78° en hauteur, 62° en largeur au plus. Une image d'attente de 84 x 56° ou de 62 x 78°,
// recadrée par « object-fit: cover », a donc toujours exactement le cadre de la caméra.
const tan = d => Math.tan(d * Math.PI / 360)
export const champ = a => 360 / Math.PI * Math.atan(a > 1 ? Math.min(tan(56), tan(84) / a) : Math.min(tan(78), tan(62) / a))

async function lireCarte(url, { w, h, pas, origine }) {
  const im = new Image(); im.src = url; await im.decode(); w = im.naturalWidth; h = im.naturalHeight
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0)
  const d = g.getImageData(0, 0, w, h).data, libre = new Uint8Array(w * h); for (let i = 0; i < libre.length; i++) libre[i] = d[4 * i] > 127 ? 1 : 0
  return { libre, w, h, pas, origine }
}

// sur : ce que la page fait des gestes. toucher(x, y, genre) : touche brève ; saisir(x, y, genre, tenu) : renvoie une prise { bouger, tourner, lacher } ou rien ;
// survoler(x, y) ou survoler(null) ; geste() : à chaque action du visiteur ; touche(e) : vrai si la touche du clavier est déjà servie.
export async function creerMarche({ R, toile, base, telephone, calme, signal, sur }) {
  const P = R.plan, C = P.collision, camera = R.camera, [x, , z] = P.depart.pos, [rx, ry, rz] = P.depart.regard, yeux = P.sol_y + P.yeux
  const [carte, basse] = await Promise.all([lireCarte(base + C.fichier, C), C.basse ? lireCarte(base + C.basse, C) : null]), sol = new Sol(carte)
  const moi = new Marcheur(sol, { x, z, cap: Math.atan2(x - rx, z - rz), penche: Math.atan2(ry - P.depart.pos[1], Math.hypot(rx - x, rz - z)) - (toile.clientHeight > toile.clientWidth ? .09 : 0), calme })      // écran debout : un peu moins de plafond
  moi.devant = (...a) => sur.devant?.(...a) ?? 9; let parPixel = .002, piece = null
  const ecoute = (c, t, f, o) => c.addEventListener(t, f, { signal, ...o })

  function cadrer(w, h) { camera.fov = champ(w / h); camera.aspect = w / h; camera.updateProjectionMatrix(); parPixel = camera.fov * Math.PI / 180 / h * (w < h ? 2.3 : 1.9) }      // l'image tourne un peu plus vite que le doigt : moins de gestes pour se retourner
  function placer() {
    camera.position.set(moi.x, yeux, moi.z); camera.rotation.set(moi.pencheVu, moi.capVu, 0, 'YXZ'); camera.updateMatrixWorld()
    const dans = (p, m) => moi.x > p.boite[0][0] + m && moi.x < p.boite[1][0] - m && moi.z > p.boite[0][2] + m && moi.z < p.boite[1][2] - m, ici = P.pieces.find(p => dans(p, .05))      // 5 cm de marge : pas de va-et-vient sur le seuil
    if (ici && ici !== piece) { piece = ici; R.piece(ici.id); sur.piece?.(ici) }
  }

  // ---- doigts et souris. Un geste est d'abord en attente : bref, c'est une touche ; long, c'est une prise ; s'il bouge, on regarde.
  const doigts = new Map(); let geste = null, minuteur = 0
  const deux = () => { const [a, b] = doigts.values(); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) } }
  const finir = () => { clearTimeout(minuteur); if (geste?.prise) geste.prise.lacher(); if (geste?.genre === 'deux') moi.ordre.avant = 0; geste = null }
  ecoute(toile, 'pointerdown', e => {
    if (e.button > 0) return
    toile.focus({ preventScroll: true }); try { toile.setPointerCapture(e.pointerId) } catch {} doigts.set(e.pointerId, { x: e.clientX, y: e.clientY }); sur.geste?.(e.pointerType); clearTimeout(minuteur)
    if (doigts.size === 2) { if (geste?.prise) { geste.deux = deux(); return } finir(); moi.arreter(); moi.lancer(0, 0); geste = { genre: 'deux', de: deux(), avant: deux() }; return }
    if (doigts.size > 2) return
    moi.lancer(0, 0); geste = { genre: 'attente', id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0, seuil: e.pointerType === 'mouse' ? 5 : 11 }
    const g = geste; minuteur = setTimeout(() => { if (geste !== g || g.genre !== 'attente') return; g.prise = sur.saisir(g.x0, g.y0, e.pointerType, true); if (g.prise) g.genre = 'prise' }, 260)
  })
  ecoute(toile, 'pointermove', e => {
    const p = doigts.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') sur.survoler?.(e.clientX, e.clientY); return }
    p.x = e.clientX; p.y = e.clientY; const g = geste; if (!g) return
    if (g.genre === 'deux') {                                             // deux doigts : vers le haut ou écartés, on avance ; sur le côté, on tourne
      if (doigts.size < 2) return
      const m = deux(), v = (g.de.y - m.y + .8 * (m.d - g.de.d)) / 95; moi.ordre.avant = Math.sign(v) * borne(Math.abs(v) - .1, 0, 1); moi.regarder((m.x - g.avant.x) * parPixel, 0); g.avant = m; return
    }
    if (g.prise && doigts.size === 2) { const m = deux(); g.prise.tourner?.(-ecart(m.a - g.deux.a)); g.deux = m; return }
    if (e.pointerId !== g.id) return
    if (g.genre === 'attente' && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > g.seuil) { clearTimeout(minuteur); g.prise = sur.saisir(g.x0, g.y0, e.pointerType, false); g.genre = g.prise ? 'prise' : 'regard'; if (!g.prise) sur.survoler?.(null) }
    if (g.genre === 'prise') g.prise.bouger(e.clientX, e.clientY)
    if (g.genre === 'regard') {
      const dx = e.clientX - g.x, dy = e.clientY - g.y, dt = Math.max(4, e.timeStamp - g.t) / 1000; moi.regarder(dx * parPixel, dy * parPixel * .8)
      g.vx = .6 * g.vx + .4 * dx * parPixel / dt; g.vy = .6 * g.vy + .4 * dy * parPixel * .8 / dt
    }
    if (g.genre !== 'attente') { g.x = e.clientX; g.y = e.clientY; g.t = e.timeStamp }
  })
  const lacher = e => {
    if (!doigts.delete(e.pointerId) || !geste) return
    const g = geste; if (doigts.size && g.prise) return
    if (doigts.size) {                                                    // il reste un doigt : il continue de regarder, sans saut et sans compter comme une touche
      finir(); const [id, p] = doigts.entries().next().value; geste = { genre: 'regard', id, x: p.x, y: p.y, t: e.timeStamp, vx: 0, vy: 0 }; return }
    const bref = g.genre === 'attente' && e.type === 'pointerup'; if (g.genre === 'regard' && e.type === 'pointerup' && e.timeStamp - g.t < 70) moi.lancer(g.vx, g.vy)
    finir(); if (bref) sur.toucher(e.clientX, e.clientY, e.pointerType); if (e.pointerType === 'mouse') sur.survoler?.(e.clientX, e.clientY)
  }
  ecoute(toile, 'pointerup', lacher); ecoute(toile, 'pointercancel', lacher); ecoute(toile, 'pointerleave', e => { if (e.pointerType === 'mouse' && !doigts.size) sur.survoler?.(null) })
  for (const t of ['contextmenu', 'gesturestart', 'gesturechange', 'dragstart']) ecoute(toile, t, e => e.preventDefault())
  ecoute(toile, 'wheel', e => { e.preventDefault(); sur.geste?.('wheel'); const u = [1, 33, 400][e.deltaMode], d = -e.deltaY * u; if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return moi.regarder(-e.deltaX * u * parPixel, 0);      // pavé tactile : deux doigts de côté, on tourne
    if (!sur.molette?.(d, e.clientX, e.clientY)) moi.avancer(borne(d, -240, 240) * .0045) }, { passive: false })

  // ---- clavier : flèches, ZQSD ou WASD (la lettre d'abord, sinon la place de la touche)
  const TOUCHES = { z: 'avant', w: 'avant', arrowup: 'avant', s: 'arriere', arrowdown: 'arriere', q: 'gauche', a: 'gauche', d: 'droite', arrowleft: 'tourneG', arrowright: 'tourneD', pageup: 'leve', pagedown: 'baisse', KeyW: 'avant', KeyS: 'arriere', KeyA: 'gauche', KeyD: 'droite' }, bas = new Set()
  const ordres = () => { const v = (a, b) => (bas.has(a) ? 1 : 0) - (bas.has(b) ? 1 : 0); Object.assign(moi.ordre, { avant: v('avant', 'arriere'), cote: v('droite', 'gauche'), tourne: v('tourneG', 'tourneD'), leve: v('leve', 'baisse') }) }
  ecoute(window, 'keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.defaultPrevented) return
    moi.ordre.vite = e.shiftKey; const k = TOUCHES[e.key.toLowerCase()] ?? TOUCHES[e.code]; if (sur.touche?.(e)) { e.preventDefault(); return }
    if (!k) return; e.preventDefault(); if (!e.repeat) { bas.add(k); ordres(); sur.geste?.('clavier') }
  })
  ecoute(window, 'keyup', e => { moi.ordre.vite = e.shiftKey; bas.delete(TOUCHES[e.key.toLowerCase()]); bas.delete(TOUCHES[e.code]); ordres() })
  const tout = () => { bas.clear(); ordres(); doigts.clear(); finir() }; ecoute(window, 'blur', tout); ecoute(document, 'visibilitychange', tout)

  const [w, h] = [toile.clientWidth || innerWidth, toile.clientHeight || innerHeight]; cadrer(w, h); placer()
  return { moi, sol, carte: basse ?? carte, cadrer, placer, yeux, get piece() { return piece }, get occupe() { return !!geste && geste.genre !== 'attente' }, maj(dt) { const b = moi.maj(dt); if (b) placer(); return b || moi.bouge } }
}
