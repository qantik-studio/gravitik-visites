// Savoir ce que l'on touche, en une fraction de milliseconde : les triangles sont rangés dans une grille de petites boîtes,
// et un rayon ne regarde que les boîtes qu'il traverse. Une grille pour tout ce qui est fixe, une petite pour chaque objet mobile.
export class Rayons {
  // maillages : maillages three.js ; pas : côté des boîtes, en mètres ; inverse : matrice qui ramène le monde dans le repère d'un objet mobile ; dans : [[x, y, z], [x, y, z]], limites utiles
  constructor(maillages, pas = .25, inverse = null, dans = null) {
    let nv = 0, nt = 0; for (const { geometry: g } of maillages) { nv += g.attributes.position.count; nt += (g.index ?? g.attributes.position).count / 3 | 0 }
    const P = this.P = new Float32Array(nv * 3), T = this.T = new Uint32Array(nt * 3), Q = this.Q = new Uint16Array(nt), a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; this.maillages = maillages; let v = 0, t = 0
    maillages.forEach((m, k) => {
      m.updateWorldMatrix(true, false); const M = inverse ? inverse.clone().multiply(m.matrixWorld) : m.matrixWorld, e = M.elements, p = m.geometry.attributes.position, ix = m.geometry.index, v0 = v, n = (ix ?? p).count
      for (let i = 0; i < p.count; i++, v++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); for (let c = 0; c < 3; c++) { const q = P[3 * v + c] = e[c] * x + e[4 + c] * y + e[8 + c] * z + e[12 + c]; if (q < a[c]) a[c] = q; if (q > b[c]) b[c] = q } }
      for (let i = 0; i + 2 < n; i += 3, t++) { for (let c = 0; c < 3; c++) T[3 * t + c] = v0 + (ix ? ix.getX(i + c) : i + c); Q[t] = k }
    })
    if (dans) for (let c = 0; c < 3; c++) { a[c] = Math.max(a[c], dans[0][c]); b[c] = Math.min(b[c], dans[1][c]) }
    this.a = a.map(q => q - .001); this.b = b.map(q => q + .001); const N = this.N = a.map((q, c) => Math.max(1, Math.ceil((this.b[c] - this.a[c]) / pas))); this.pas = pas; this.triangles = t
    // deux passes : on compte, puis on range
    const compte = new Uint32Array(N[0] * N[1] * N[2] + 1), lo = [0, 0, 0], hi = [0, 0, 0]
    const cases = f => { for (let i = 0; i < t; i++) {
      let hors = false; for (let c = 0; c < 3; c++) { const p = P[3 * T[3 * i] + c], q = P[3 * T[3 * i + 1] + c], r = P[3 * T[3 * i + 2] + c], u = Math.min(p, q, r), w = Math.max(p, q, r); if (w < this.a[c] || u > this.b[c]) hors = true; lo[c] = Math.max(0, Math.floor((u - this.a[c]) / pas)); hi[c] = Math.min(N[c] - 1, Math.floor((w - this.a[c]) / pas)) }
      if (!hors) for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) f((z * N[1] + y) * N[0] + x, i)
    } }
    cases(o => { compte[o + 1]++ }); for (let i = 1; i < compte.length; i++) compte[i] += compte[i - 1]
    const place = compte.slice(), liste = this.liste = new Uint32Array(compte[compte.length - 1]); cases((o, i) => { liste[place[o]++] = i }); this.debut = compte
  }
  // Premier triangle rencontré depuis o dans la direction d (longueur 1) : { t, maillage, n } ou null
  lancer(o, d, max = Infinity) {
    const { a, b, N, pas, P, T, liste, debut } = this; let t0 = 0, t1 = max
    for (let c = 0; c < 3; c++) { if (Math.abs(d[c]) < 1e-9) { if (o[c] < a[c] || o[c] > b[c]) return null; continue } const u = (a[c] - o[c]) / d[c], v = (b[c] - o[c]) / d[c]; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)) }
    if (t0 > t1) return null
    const i = [0, 0, 0], s = [0, 0, 0], prochain = [0, 0, 0], saut = [0, 0, 0]
    for (let c = 0; c < 3; c++) { const q = o[c] + d[c] * (t0 + 1e-6) - a[c]; i[c] = Math.min(N[c] - 1, Math.max(0, Math.floor(q / pas))); s[c] = Math.sign(d[c]); prochain[c] = s[c] ? (a[c] + (i[c] + (s[c] > 0 ? 1 : 0)) * pas - o[c]) / d[c] : Infinity; saut[c] = s[c] ? pas / Math.abs(d[c]) : Infinity }
    let mieux = max, qui = -1
    for (;;) {
      const k = (i[2] * N[1] + i[1]) * N[0] + i[0], c = prochain[0] < prochain[1] ? (prochain[0] < prochain[2] ? 0 : 2) : prochain[1] < prochain[2] ? 1 : 2
      for (let q = debut[k]; q < debut[k + 1]; q++) {
        const f = 3 * liste[q], A = 3 * T[f], B = 3 * T[f + 1], C = 3 * T[f + 2], ax = P[A], ay = P[A + 1], az = P[A + 2], ux = P[B] - ax, uy = P[B + 1] - ay, uz = P[B + 2] - az, vx = P[C] - ax, vy = P[C + 1] - ay, vz = P[C + 2] - az
        const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx, det = ux * px + uy * py + uz * pz; if (det > -1e-12 && det < 1e-12) continue
        const wx = o[0] - ax, wy = o[1] - ay, wz = o[2] - az, u = (wx * px + wy * py + wz * pz) / det; if (u < 0 || u > 1) continue
        const rx = wy * uz - wz * uy, ry = wz * ux - wx * uz, rz = wx * uy - wy * ux, v = (d[0] * rx + d[1] * ry + d[2] * rz) / det; if (v < 0 || u + v > 1) continue
        const t = (vx * rx + vy * ry + vz * rz) / det; if (t > 1e-4 && t < mieux) { mieux = t; qui = liste[q] }
      }
      if (mieux <= prochain[c] || prochain[c] > t1) break
      i[c] += s[c]; if (i[c] < 0 || i[c] >= N[c]) break
      prochain[c] += saut[c]
    }
    if (qui < 0) return null
    const [A, B, C] = [0, 1, 2].map(c => 3 * T[3 * qui + c]), u = [0, 1, 2].map(c => P[B + c] - P[A + c]), v = [0, 1, 2].map(c => P[C + c] - P[A + c]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, k = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0 ? -1 / l : 1 / l
    return { t: mieux, maillage: this.maillages[this.Q[qui]], n: n.map(q => q * k) }
  }
}
