// Toucher les objets : lampes, portes, meubles, couleurs. On touche l'objet lui-même ; une étiquette courte apparaît près de lui.
import { Box3, Quaternion, Vector3 } from 'three'
import { RAYON, distRect, ecart, rectangle } from './marche.js'
import { Rayons } from './rayons.js'
const borne = (v, a, b) => Math.min(b, Math.max(a, v)), HAUT = new Vector3(0, 1, 0), v = new Vector3(), q = new Quaternion()
const css = rgb => `rgb(${rgb.map(c => Math.round(255 * (c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055))).join(' ')})`      // couleur linéaire -> couleur d'écran
// ce que chaque finition permet de toucher ; couleurs : nombre d'entrées de plan.json proposées
const PERMIS = { 1: { lampe: 1, couleurs: 1 }, 2: { lampe: 1, porte: 1, meuble: 1, couleurs: 99 } }

// deux rectangles au sol se recouvrent-ils ? (axes séparateurs, 5 mm de tolérance)
function recouvre(p, r) {
  const dx = r.x - p.x, dz = r.z - p.z
  for (const [a, b] of [[p, r], [r, p]]) for (const [ux, uz, d] of [[a.c, -a.s, a.a], [a.s, a.c, a.b]]) if (Math.abs(dx * ux + dz * uz) > d + b.a * Math.abs(b.c * ux - b.s * uz) + b.b * Math.abs(b.s * ux + b.c * uz) - .005) return false
  return true
}

export function creerGestes({ R, marche, calque, calme, signal, dire, aider, fondu, surLampe }) {
  const P = R.plan, camera = R.camera, SOL = P.sol_y, { moi, sol, carte } = marche, $ = s => calque.querySelector(s)
  let N = 2, L = 1, H = 1, marges = { h: 12, d: 12, b: 90, g: 12 }, choisi = null, souris = null, bougeSouris = false, survole = null, outil = ''
  const vibrer = () => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8) }

  // ------------------------------------------------------------ les objets que l'on peut toucher
  const cibles = [], parNoeud = new Map(), boiteDe = n => n.boite ??= new Box3().setFromObject(n)
  R.scene.updateMatrixWorld(true)
  const ajoute = (c, noms) => { c.noeuds = noms.map(n => R.noeud(n)).filter(Boolean); if (!c.noeuds.length) return; cibles.push(c); for (const n of c.noeuds) if (!parNoeud.has(n)) parNoeud.set(n, c) }
  // objet mobile : sa pose de départ, puis un angle autour de son pivot et un déplacement
  const mobile = (c, n, pivot, base) => ajoute({ ...c, nom2: n, noeud: R.noeud(n), pivot, base, angle: 0, dx: 0, dz: 0 }, [n])
  for (const l of P.lumieres) if (l.genre === 'lampe') ajoute({ genre: 'lampe', id: l.id, nom: l.nom, piece: l.piece, points: (l.points ?? [l.pos]).map(p => new Vector3(...p)) }, l.noeuds)
  for (const p of P.portes ?? []) { const n = R.noeud(p.noeud); if (!n) continue
    const b = boiteDe(n), m = b.getCenter(new Vector3()), base = rectangle(m.x, m.z, (b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2), long = base.a > base.b
    // devant chaque porte, un espace où les meubles ne se posent pas : on peut toujours passer
    const prof = p.genre === 'battante' ? 2 * Math.max(base.a, base.b) : .55, libre = rectangle(m.x, m.z, long ? base.a : base.b + prof, long ? base.b + prof : base.b)
    mobile({ genre: 'porte', nom: p.nom ?? 'Porte', type: p.genre, tour: (p.angle_deg ?? 0) * Math.PI / 180, course: p.course ?? [0, 0, 0], libre, ouvre: p.ouverte ? 1 : 0, p: p.ouverte ? 1 : 0, vp: 0, depart: p.ouverte ? 1 : 0 }, p.noeud, p.pivot ? new Vector3(...p.pivot) : m, base) }
  for (const m of P.meubles ?? []) if (R.noeud(m.noeud)) mobile({ genre: 'meuble', nom: m.nom, vise: null, viseAngle: 0, gene: 0 }, m.noeud, new Vector3(m.centre[0], SOL, m.centre[1]), rectangle(...m.centre, ...m.demi, m.rot ?? 0))
  ;(P.couleurs ?? []).forEach((c, rang) => ajoute({ genre: 'couleur', nom: c.nom, choix: c.choix, rang, actif: 0, mur: /mur/i.test(c.nom) }, c.noeuds))
  const permis = c => c && (c.genre === 'couleur' ? c.rang < PERMIS[N].couleurs : PERMIS[N][c.genre]), mobiles = cibles.filter(c => c.noeud), portes = cibles.filter(c => c.genre === 'porte'), meubles = cibles.filter(c => c.genre === 'meuble'), lampes = cibles.filter(c => c.genre === 'lampe')

  // les triangles : une grille pour ce qui ne bouge pas, une par objet mobile (dans sa pose de départ)
  const vitres = new Set((P.reflets?.vitres ?? []).map(n => R.noeud(n)).filter(Boolean)), cacheCible = new Map(), fixes = []
  const remonte = (o, f) => { for (let n = o; n; n = n.parent) { const r = f(n); if (r) return r } return null }
  const cibleDe = m => { if (!cacheCible.has(m)) cacheCible.set(m, remonte(m, n => parNoeud.get(n))); return cacheCible.get(m) }
  const solide = m => m.isMesh && m.geometry?.attributes.position && !(m.material?.transparent && m.material.opacity < .5)
  R.scene.traverseVisible(m => { if (solide(m) && !remonte(m, n => n.userData.decor || vitres.has(n) || (parNoeud.get(n)?.noeud ? 1 : 0))) fixes.push(m) })
  const bas = [0, 1, 2].map(i => Math.min(...P.pieces.map(p => p.boite[0][i])) - .6), haut = [0, 1, 2].map(i => Math.max(...P.pieces.map(p => p.boite[1][i])) + .6)
  const grille = new Rayons(fixes, .25, null, [bas, haut])
  for (const c of mobiles) { const l = []; c.noeud.traverse(m => { if (m.isMesh && m.geometry?.attributes.position && !remonte(m, n => n.userData.decor)) l.push(m) }); c.grille = new Rayons(l, .1); const opaques = l.filter(m => solide(m) && !remonte(m, n => vitres.has(n))); c.opaque = opaques.length < l.length ? new Rayons(opaques, .1) : c.grille; c.haut = c.grille.b[1]; c.repos = { p: c.noeud.position.clone(), q: c.noeud.quaternion.clone() } }

  // ------------------------------------------------------------ poser un objet mobile, savoir s'il gêne
  const rect = (c, angle = c.angle, dx = c.dx, dz = c.dz) => { const { base: b, pivot: p } = c, C = Math.cos(angle), S = Math.sin(angle), x = b.x - p.x, z = b.z - p.z; return rectangle(p.x + x * C + z * S + dx, p.z - x * S + z * C + dz, b.a, b.b, b.rot + angle) }
  function poser(c) {
    q.setFromAxisAngle(HAUT, c.angle); c.noeud.position.copy(c.repos.p).sub(c.pivot).applyQuaternion(q).add(c.pivot); c.noeud.position.x += c.dx; c.noeud.position.z += c.dz; c.noeud.quaternion.copy(q).multiply(c.repos.q)
    c.rect = rect(c); sol.pose(c.nom2, c.rect); R.bouge(c.noeud)
  }
  const poserPorte = c => { const p = c.p; if (c.type === 'coulissante') { c.dx = p * c.course[0]; c.dz = p * c.course[2] } else c.angle = p * c.tour; poser(c) }
  // points du meuble posés sur un mur ou un meuble fixe, puis tout ce qui empêche : autre meuble, porte, passage, visiteur
  function gene(r, c) {
    let n = 0; for (const o of mobiles) if (o !== c && ((o.genre === 'porte' && recouvre(r, o.libre)) || recouvre(r, o.rect))) n += 1000
    if (distRect(r, moi.x, moi.z) < RAYON + .015) n += 1000
    const { libre, w, h, pas, origine: [x0, z0] } = carte, nu = Math.max(1, Math.ceil(r.a / .025)), nv = Math.max(1, Math.ceil(r.b / .025))
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const a = r.a * (2 * i / nu - 1), b = r.b * (2 * j / nv - 1), x = Math.floor((r.x + a * r.c + b * r.s - x0) / pas), z = Math.floor((r.z - a * r.s + b * r.c - z0) / pas); if (x < 0 || z < 0 || x >= w || z >= h || !libre[z * w + x]) n++ }
    return n
  }
  // place le meuble si rien ne gêne plus qu'avant (un tabouret rangé sous l'îlot peut donc toujours en sortir)
  const tente = (c, angle, dx, dz) => { const g = gene(rect(c, angle, dx, dz), c); if (g > c.gene) return false; Object.assign(c, { angle, dx, dz, gene: g }); return true }
  function pousser(c, x, z) {                                             // glisse par pas de 2 cm ; contre un obstacle, essaie en biais : le meuble longe le mur
    const n = Math.max(1, Math.ceil(Math.hypot(x, z) / .02)); let bouge = false; c.gene = gene(rect(c), c)
    for (let k = 0; k < n; k++) { let ok = false; for (const a of [0, .3, -.3, .6, -.6, .95, -.95, 1.3, -1.3]) { const f = Math.cos(a) / n, s = Math.sin(a); if (tente(c, c.angle, c.dx + (x * Math.cos(a) + z * s) * f, c.dz + (z * Math.cos(a) - x * s) * f)) { ok = bouge = true; break } } if (!ok) break }
    return bouge
  }
  function pivoter(c, d) {                                                // tourne par pas de 3 degrés ; contre un mur, s'en écarte de quelques centimètres
    const n = Math.max(1, Math.ceil(Math.abs(d) / .05)); c.gene = gene(rect(c), c); for (let k = 0; k < n; k++) { const a = c.angle + d / n; let ok = tente(c, a, c.dx, c.dz)
      for (let r = .02; !ok && r < .13; r += .03) for (let t = 0; t < 6.28 && !ok; t += .524) ok = tente(c, a, c.dx + r * Math.cos(t), c.dz + r * Math.sin(t))
      if (!ok) return false } return true
  }
  for (const c of mobiles) c.genre === 'porte' ? poserPorte(c) : poser(c)
  for (const c of meubles) c.gene = gene(c.rect, c)

  // ------------------------------------------------------------ viser : ce qui se trouve sous un point de l'écran
  let cadre = { left: 0, top: 0 }
  const oeil = () => camera.position.toArray()
  const direction = (x, y) => v.set((x - cadre.left) / L * 2 - 1, 1 - (y - cadre.top) / H * 2, .5).unproject(camera).sub(camera.position).normalize().toArray()
  function lancer(o, d, max = 60, opaque = false) {                       // opaque : à travers les vitres des portes
    let m = grille.lancer(o, d, max); if (m) m.cible = cibleDe(m.maillage)
    for (const c of mobiles) {                                            // le rayon est ramené dans la pose de départ de l'objet
      const C = Math.cos(-c.angle), S = Math.sin(-c.angle), x = o[0] - c.pivot.x - c.dx, z = o[2] - c.pivot.z - c.dz, r = c[opaque ? 'opaque' : 'grille'].lancer([c.pivot.x + x * C + z * S, o[1], c.pivot.z - x * S + z * C], [d[0] * C + d[2] * S, d[1], d[2] * C - d[0] * S], m?.t ?? max); if (r) { m = r; m.cible = c }
    }
    if (m) m.point = o.map((a, i) => a + d[i] * m.t); return m
  }
  function viser(x, y, genre) {                                           // un doigt est large : une petite lampe se touche aussi juste à côté
    const o = oeil(), m = lancer(o, direction(x, y)); if (m?.cible && m.cible.genre !== 'couleur') return m
    const large = genre === 'mouse' ? 7 : 22; for (const r of [.5, 1]) for (let k = 0; k < 8; k++) { const n = lancer(o, direction(x + r * large * Math.cos(k * .785), y + r * large * Math.sin(k * .785))); if (n?.cible?.genre === 'lampe') return n }
    return m
  }
  const estSol = m => m && m.n[1] > .7 && m.point[1] < SOL + .08

  // ------------------------------------------------------------ étiquette, jauge, nuancier, traits au sol
  const etiquette = $('.int-etiquette'), [premier, second] = etiquette.children, jauge = $('.int-jauge'), nuancier = $('.int-nuancier'), rond = $('.int-sol .ici'), contour = $('.int-sol .contour')
  const E = { c: null, pts: [], cote: null, reste: 0, w: 0, h: 0, dessus: false }
  const ecran = p => { v.copy(p).project(camera); return v.z > 1 ? null : [(v.x * .5 + .5) * L, (.5 - v.y * .5) * H] }
  function cadreDe(pts) {                                                 // la place de ces points du monde à l'écran : [gauche, haut, droite, bas], ou null s'ils sont hors de vue
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
    for (const p of pts) { v.copy(p).applyMatrix4(camera.matrixWorldInverse); if (v.z > -.1) continue; v.applyMatrix4(camera.projectionMatrix); const x = (v.x * .5 + .5) * L, y = (.5 - v.y * .5) * H; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    return x1 > 0 && y1 > 0 && x0 < L && y0 < H ? [Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, L), Math.min(y1, H)] : null
  }
  const COTES = { haut: (f, w, h, e) => [(f[0] + f[2] - w) / 2, f[1] - e - h], bas: (f, w, h, e) => [(f[0] + f[2] - w) / 2, f[3] + e], droite: (f, w, h, e) => [f[2] + e, (f[1] + f[3] - h) / 2], gauche: (f, w, h, e) => [f[0] - e - w, (f[1] + f[3] - h) / 2], dedans: (f, w, h) => [(f[0] + f[2] - w) / 2, (f[1] + f[3] - h) / 2], fond: (f, w) => [(L - w) / 2, H] }
  function caler(el, etat, f, w, h, e, cotes) {                           // à côté de l'objet sans le cacher, toujours entier dans l'écran, jamais sur les boutons
    for (const c of etat.cote ? [etat.cote, ...cotes] : cotes) {
      const [x, y] = COTES[c](f, w, h, e), a = borne(x, marges.g, Math.max(marges.g, L - w - marges.d)), b = borne(y, marges.h, Math.max(marges.h, H - h - marges.b))
      if ((c === 'haut' || c === 'bas') && Math.abs(b - y) > 1 || (c === 'droite' || c === 'gauche') && Math.abs(a - x) > 1) continue
      etat.cote = c; el.style.transform = `translate3d(${Math.round(a)}px, ${Math.round(b)}px, 0)`; return
    }
  }
  const pres = (l, p, d) => l.reduce((a, b) => d(b, p) < d(a, p) ? b : a)
  const silhouette = n => n.silhouette ??= (() => { const l = []; n.traverse(m => { if (!m.isMesh) return; const p = m.geometry.attributes.position, pas = Math.ceil(p.count / 120); for (let i = 0; i < p.count; i += pas) l.push(m.localToWorld(new Vector3().fromBufferAttribute(p, i))) }); return l })()
  function pointsDe(c, m) {                                               // la partie de l'objet près de laquelle on écrit : quelques points de sa silhouette
    const p = m ? new Vector3(...m.point) : camera.position
    if (c.genre === 'lampe') { const a = pres(c.points, p, (a, q) => a.distanceTo(q)); return [0, 1, 2, 3, 4, 5, 6, 7].map(k => new Vector3(a.x + (k & 1 ? .17 : -.17), a.y + (k & 2 ? .17 : -.17), a.z + (k & 4 ? .17 : -.17))) }
    if (c.genre === 'porte') { const a = [new Vector3(c.rect.x, SOL + 1.2, c.rect.z)]; return m && !cadreDe(a) ? [p] : a }
    if (c.noeud) { const { P } = c.grille, pas = 3 * Math.ceil(P.length / 480), C = Math.cos(c.angle), S = Math.sin(c.angle), l = []; for (let i = 0; i < P.length; i += pas) { const x = P[i] - c.pivot.x, z = P[i + 2] - c.pivot.z; l.push(new Vector3(c.pivot.x + x * C + z * S + c.dx, P[i + 1], c.pivot.z - x * S + z * C + c.dz)) } return l }
    return silhouette(pres(c.noeuds, p, (n, q) => boiteDe(n).distanceToPoint(q)))
  }
  const allumee = c => R.etatLampe(c.id)?.allumee
  function textes(c) {
    if (c.genre === 'lampe') return allumee(c) ? ['Éteindre', N > 1 ? (R.etatLampe(c.id).teinte === 'neutre' ? 'Chaude' : 'Neutre') : ''] : ['Allumer', '']
    if (c.genre === 'porte') return [c.ouvre ? 'Fermer' : 'Ouvrir', '']
    if (c.genre === 'meuble') return [c === choisi ? 'Tourner' : 'Déplacer', '']
    return ['Couleur', '']
  }
  function montrer(c, m, duree = 1.2) {
    if (!c) { if (E.c) { E.c = null; etiquette.classList.remove('vu') } return }
    const [a, b] = textes(c); if (c !== E.c || premier.textContent !== a || second.textContent !== b) {
      premier.textContent = a; premier.setAttribute('aria-label', `${a}, ${c.nom}`); second.textContent = b; second.hidden = !b; if (b) second.setAttribute('aria-label', `Lumière ${b.toLowerCase()}, ${c.nom}`); E.w = etiquette.offsetWidth; E.h = etiquette.offsetHeight }
    if (c !== E.c) E.cote = null; if (c !== E.c || (m && c.genre !== 'couleur')) E.pts = c.genre === 'couleur' && m ? [new Vector3(...m.point)] : pointsDe(c, m)      // l'étiquette d'une couleur reste où elle est apparue
    E.c = c; E.reste = duree; etiquette.classList.add('vu')
  }
  premier.addEventListener('click', () => E.c && agir(E.c, null, true), { signal })
  second.addEventListener('click', () => { const c = E.c; if (c?.genre !== 'lampe') return; teinte(c); montrer(c, null, 5) }, { signal })
  etiquette.addEventListener('pointerenter', () => { E.dessus = true }, { signal }); etiquette.addEventListener('pointerleave', () => { E.dessus = false }, { signal })
  etiquette.addEventListener('keydown', e => { const s = { ArrowUp: .1, ArrowDown: -.1 }[e.key]; if (s && E.c?.genre === 'lampe' && N > 1) { e.preventDefault(); const l = R.etatLampe(E.c.id); regler(E.c, { allumee: true, intensite: borne((l.allumee ? l.intensite : 0) + s, .1, 1) }); dire(`${E.c.nom}, ${Math.round(100 * R.etatLampe(E.c.id).intensite)} %`); montrer(E.c, null, 5) } }, { signal })

  // Trait posé au sol, vu en perspective : ce qui passe derrière un meuble ou un mur n'est pas dessiné.
  const auSol = (o, x, y, z) => { const d = [x - o[0], y - o[1], z - o[2]], l = Math.hypot(...d), m = lancer(o, d.map(a => a / l), l, true); return !m || m.t > l - .04 || estSol(m) }
  function trace(el, pts, y = SOL + .03) {
    const o = oeil(), n = pts.length, mot = p => p[0].toFixed(1) + ' ' + p[1].toFixed(1), mi = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const e = pts.map(([x, z]) => { v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse); if (v.z > -.12) return null; v.applyMatrix4(camera.projectionMatrix); return [(v.x * .5 + .5) * L, (.5 - v.y * .5) * H] }), vu = pts.map((p, i) => !!e[i] && auSol(o, p[0], y, p[1])); let d = '', plume = false
    for (let i = 0; i <= n; i++) {
      const k = i % n, j = (i + n - 1) % n; if (i && vu[k] !== vu[j] && e[k] && e[j]) {      // bord d'un objet : on cherche l'endroit exact où le trait disparaît
        let a = 0, b = 1; for (let s = 0; s < 5; s++) { const t = (a + b) / 2, [x, z] = mi(pts[j], pts[k], t); auSol(o, x, y, z) === vu[j] ? a = t : b = t } d += (vu[j] ? 'L' : 'M') + mot(mi(e[j], e[k], a)); plume = true }
      if (vu[k]) { d += (plume ? 'L' : 'M') + mot(e[k]); plume = true } else plume = false
    }
    el.setAttribute('d', d); el.classList.toggle('plein', vu.every(Boolean))
  }
  const cercle = (x, z, r) => Array.from({ length: 40 }, (_, k) => [x + r * Math.cos(k * Math.PI / 20), z + r * Math.sin(k * Math.PI / 20)])
  const arrondi = (r, m = .06, c = .1) => { const a = r.a + m - c, b = r.b + m - c; return [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([i, j], k) => Array.from({ length: 7 }, (_, t) => { const w = (k + t / 6) * Math.PI / 2, u = i * a + c * Math.cos(w), s = j * b + c * Math.sin(w); return [r.x + u * r.c + s * r.s, r.z - u * r.s + s * r.c] })).flatMap((p, i, l) => { const q = l[(i + 1) % l.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / .09); return Array.from({ length: n }, (_, k) => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]) }) }
  const but = { x: 0, y: SOL + .03, z: 0, op: 0, vise: 0, taille: 1, arrivee: false }
  const repere = (x, z, arrivee) => { if (arrivee || !but.arrivee) Object.assign(but, { x, z, y: (grille.lancer([x, SOL + .3, z], [0, -1, 0], .5)?.t ?? .3) * -1 + SOL + .31, vise: arrivee ? 1 : .6, arrivee, taille: arrivee ? 1.45 : 1 }) }

  // ------------------------------------------------------------ lampes
  const regler = (c, e) => { R.lampe(c.id, e); surLampe?.(c.id) }
  const teinte = c => { const t = R.etatLampe(c.id).teinte === 'neutre' ? 'chaude' : 'neutre'; regler(c, { allumee: true, teinte: t }); dire(`${c.nom}, lumière ${t}`) }
  function basculer(c) {                                                  // niveau 1 : toutes les lampes de la pièce ; niveau 2 : celle qu'on touche
    const on = !allumee(c), l = N > 1 ? [c] : lampes.filter(o => o.piece === c.piece); for (const o of l) regler(o, { allumee: on }); vibrer(); dire(`${N > 1 ? c.nom : 'Lampes de la pièce'}, ${on ? 'allumé' : 'éteint'}`)
    if (on && N > 1) aider('dose')
  }
  function doser(c, x0, y0) {
    const e = R.etatLampe(c.id), i0 = e.intensite || 1, w = 58, h = 158, gauche = x0 - cadre.left, haut = y0 - cadre.top, t0 = performance.now(); let i = i0, glisse = false; if (!e.allumee) regler(c, { allumee: true }); vibrer(); montrer(null)
    const voir = i => { jauge.style.setProperty('--dose', i); jauge.classList.toggle('bas', i < .2); jauge.classList.toggle('neutre', R.etatLampe(c.id).teinte === 'neutre'); jauge.lastElementChild.textContent = Math.round(100 * i) + ' %' }
    jauge.style.transform = `translate3d(${Math.round(borne(gauche + 66 + w < L - marges.d ? gauche + 66 : gauche - 66 - w, marges.g, L - w - marges.d))}px, ${Math.round(borne(haut - h / 2, marges.h, H - h - marges.b))}px, 0)`; voir(i0); jauge.classList.add('vu')
    return { bouger(x, y) { if (!glisse && Math.abs(y - y0) < 5) return; glisse = true; i = borne(i0 + (y0 - y) / 170, 0, 1); regler(c, i < .03 ? { allumee: false } : { allumee: true, intensite: i }); voir(i < .03 ? 0 : i) },
      lacher() { jauge.classList.remove('vu'); if (!glisse && e.allumee && performance.now() - t0 < 400) { basculer(c); return montrer(c, null, 5) } if (i < .03) regler(c, { intensite: i0 }); aider(null); dire(`${c.nom}, ${i < .03 ? 'éteint' : Math.round(100 * i) + ' %'}`); montrer(c, null, 5) } }      // ramenée à zéro, elle est éteinte et garde sa dose d'avant
  }

  // ------------------------------------------------------------ portes et meubles
  function ouvrirPorte(c, o = c.ouvre ? 0 : 1) { c.ouvre = o; c.bouge = true; vibrer(); dire(`${c.nom} ${o ? 'ouverte' : 'fermée'}`) }
  function choisir(c) { if (c === choisi) return; choisi = c; contour.classList.toggle('vu', !!c); if (c) { vibrer(); aider('meuble'); dire(`${c.nom} : glissez pour le déplacer`) } montrer(c, null, 60) }
  const tourner = (c, a) => { c.viseAngle = (c.tourne ? c.viseAngle : c.angle) + a; c.depuis = c.angle; c.tourne = true; c.bute = 0 }
  function prendre(c, m) {                                                // le point saisi reste sous le doigt
    choisir(c); vibrer(); montrer(null); const h = Math.max(SOL + .02, Math.min(m.point[1], camera.position.y - .25)), o = oeil(), sous = (x, y) => { const d = direction(x, y), t = d[1] < -.02 ? Math.min((h - o[1]) / d[1], 6 / Math.hypot(d[0], d[2])) : 6 / Math.hypot(d[0], d[2]); return [o[0] + d[0] * t, o[2] + d[2] * t] }
    const ex = c.dx - m.point[0], ez = c.dz - m.point[2]; c.vise = [c.dx, c.dz]
    return { bouger(x, y) { const [a, b] = sous(x, y); c.vise = [a + ex, b + ez]; aider(null) }, tourner(a) { pivoter(c, a); c.bouge = true }, lacher() { c.vise = null; if (c === choisi) montrer(c, null, 60) } }
  }
  function animer(dt) {
    let vif = false
    for (const c of portes) {                                             // ressort amorti : départ franc, fin douce, et l'on peut changer d'avis en route
      if (!c.bouge) continue; vif = true; const w = c.type === 'battante' ? 5.2 : 4.6, avant = c.p, n = Math.max(1, Math.ceil(dt / .008)), e = dt / n; for (let k = 0; k < n; k++) { c.vp += (w * w * (c.ouvre - c.p) - 2 * w * c.vp) * e; c.p += c.vp * e }
      if (Math.abs(c.ouvre - c.p) < .002 && Math.abs(c.vp) < .01) { c.p = c.ouvre; c.vp = 0; c.bouge = false }
      poserPorte(c)
      if (sol.distance(moi.x, moi.z) < RAYON - .01) { moi.arreter(); if (!moi.degager(3 * dt)) { c.p = avant; c.vp = 0; c.bouge = true; poserPorte(c) } }      // elle nous pousse doucement ; si l'on ne peut pas reculer, elle attend
    }
    for (const c of meubles) {
      let b = c.bouge; c.bouge = false
      if (c.vise) { const k = 1 - Math.exp(-dt / .075), x = (c.vise[0] - c.dx) * k, z = (c.vise[1] - c.dz) * k, l = Math.hypot(x, z), m = Math.min(1, 3.2 * dt / (l || 1)); if (l > 2e-4) b = pousser(c, x * m, z * m) || b }
      if (c.tourne) {
        const reste = c.viseAngle - c.angle, pas = reste * (1 - Math.exp(-dt / .11)); if (Math.abs(reste) < .006) { b = pivoter(c, reste) || b; c.tourne = false }
        else if (pivoter(c, pas)) { c.bute = 0; b = true } else if ((c.bute += dt) > .15) { if (c.viseAngle === c.depuis) c.tourne = false; else { c.viseAngle = c.depuis; c.bute = 0; dire('Pas assez de place pour tourner') } }      // pas la place : il revient
        vif = true
      }
      if (b) { poser(c); vif = true }
    }
    return vif
  }

  // ------------------------------------------------------------ couleurs : un nuancier d'une seule pièce, près de l'objet
  let teinteEnCours = null
  function ouvrirNuancier(c, m) {
    nuancier.firstElementChild.textContent = c.nom; const b = nuancier.children[1], nom = nuancier.lastElementChild; b.replaceChildren(...c.choix.map((k, i) => {
      const e = document.createElement('button'); e.type = 'button'; e.style.background = css(k.rgb); e.setAttribute('aria-label', k.nom); e.setAttribute('aria-pressed', i === c.actif)
      e.addEventListener('click', () => { const de = c.choix[c.actif].rgb; c.actif = i; [...b.children].forEach((o, j) => o.setAttribute('aria-pressed', j === i)); nom.textContent = k.nom; teinteEnCours = { c, de: teinteEnCours?.c === c ? teinteEnCours.la : de, vers: k.rgb, t: 0, la: de }; dire(`${c.nom}, ${k.nom}`) }); return e }))
    nom.textContent = c.choix[c.actif].nom; montrer(null); nuancier.setAttribute('aria-label', `Couleur, ${c.nom}`); nuancier.pts = pointsDe(c, m); nuancier.cote = null; nuancier.w = nuancier.offsetWidth; nuancier.h = nuancier.offsetHeight; nuancier.classList.add('vu'); nuancier.ouvert = c; suivre()
  }
  const fermerNuancier = () => { if (!nuancier.ouvert) return false; nuancier.classList.remove('vu'); nuancier.ouvert = null; return true }

  // ------------------------------------------------------------ ce que fait une touche
  function agir(c, m, clavier) {
    if (!permis(c)) return
    if (c.genre === 'lampe') { basculer(c); montrer(c, m, 5) }
    else if (c.genre === 'porte') { ouvrirPorte(c); montrer(c, m, 1.6) }
    else if (c.genre === 'meuble') { if (c === choisi) { if (clavier) tourner(c, Math.PI / 4); else choisir(null) } else choisir(c) }
    else ouvrirNuancier(c, m)
  }
  function toucher(x, y, genre) {
    const m = viser(x, y, genre), c = m?.cible, ferme = fermerNuancier(); if (choisi && c !== choisi) { choisir(null); if (!estSol(m) && !permis(c)) return }
    if (permis(c)) { if (ferme && c.genre === 'couleur') return; return agir(c, m) }
    if (!m || m.point[1] > SOL + 2.3 || (ferme && !estSol(m))) return
    aller(m.point[0], m.point[2], !estSol(m))
  }
  function aller(x, z, approche) {                                        // vers le sol touché, ou au plus près d'un objet touché
    if (approche && Math.hypot(x - moi.x, z - moi.z) < .9) return
    if (calme) return fondu(() => { moi.sauter(x, z); marche.placer() })
    const a = moi.aller(x, z); if (a) { repere(a.x, a.z, true); but.op = Math.max(but.op, .4) }
  }
  const sur = {
    toucher, survoler(x, y) { souris = x === null ? null : [x, y]; bougeSouris = true },
    saisir(x, y, genre, tenu) { if (N < 2) return null; const m = viser(x, y, genre), c = m?.cible; if (c?.genre === 'meuble' && (tenu || c === choisi)) return prendre(c, m); if (c?.genre === 'lampe' && tenu) return doser(c, x, y); return null },
    devant(x, z, ux, uz) {                                                // vue libre devant soi à hauteur des yeux, vitres non comptées : la médiane de cinq regards
      const y = camera.position.y; return [-.42, -.2, 0, .2, .42].map(a => lancer([x, y, z], [ux * Math.cos(a) - uz * Math.sin(a), 0, ux * Math.sin(a) + uz * Math.cos(a)], 1.5, true)?.t ?? 1.5).sort((a, b) => a - b)[2] },
    molette(d, x, y) { if (!choisi || viser(x, y, 'mouse')?.cible !== choisi) return false; tourner(choisi, borne(d, -100, 100) * .0026); return true },
    touche(e) {                                                           // clavier : Entrée ou E agit sur l'objet visé ; un meuble choisi se déplace avec les flèches
      const k = e.key, dehors = !calque.contains(e.target); if (k === 'Escape') { const f = fermerNuancier() || !!choisi; choisir(null); return f }
      if (choisi && dehors && k.startsWith('Arrow')) { const i = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(k), a = Math.round(moi.capVu / (Math.PI / 2)) * Math.PI / 2 - i * Math.PI / 2; if (pousser(choisi, -Math.sin(a) * .06, -Math.cos(a) * .06)) choisi.bouge = true; return true }
      if (dehors && !e.repeat && (k === 'Enter' || k === ' ' || k.toLowerCase() === 'e')) { const [c, m] = E.c ? [E.c] : regardee(); if (c) agir(c, m, true); return !!c || k === ' ' } return false },
  }

  // ------------------------------------------------------------ à chaque image
  const visible = (c, p) => { const o = oeil(), d = [p.x - o[0], p.y - o[1], p.z - o[2]], l = Math.hypot(...d), m = lancer(o, d.map(a => a / l), l + .3); return !m || m.cible === c || m.t > l - .12 }
  const reperes = c => c.points ?? (c.noeud ? [new Vector3(c.rect.x, c.genre === 'porte' ? SOL + 1.2 : (SOL + c.haut) / 2, c.rect.z)] : c.noeuds.map(n => boiteDe(n).getCenter(new Vector3())))
  function regardee() {                                                   // l'objet le plus au centre du regard, à moins de 4,5 m : [objet, endroit]
    let mieux = [], k = .24 * Math.min(L, H); for (const c of cibles) if (permis(c) && !c.mur) for (const p of reperes(c)) {
      const e = p.distanceTo(camera.position) < 4.5 && ecran(p); if (!e) continue; const d = Math.hypot(e[0] - L / 2, e[1] - H / 2) * (c.genre === 'couleur' ? 1.6 : 1); if (d < k && visible(c, p)) { k = d; mieux = [c, { point: p.toArray() }] } }
    return mieux
  }
  let immobile = 0, vue = [0, 0, 0], montree = null
  function etiqueter(dt, bouge) {
    immobile = bouge ? 0 : immobile + dt
    if (outil === 'mouse' || souris) {                                   // à la souris : l'objet survolé, ou un rond au sol là où l'on irait
      if (!souris) { survole = null; toile.style.cursor = ''; if (!but.arrivee) but.vise = 0 }
      else if (bougeSouris || bouge) { bougeSouris = false; const m = viser(...souris, 'mouse'), c = m?.cible; survole = null
        if (permis(c) && !c.mur) { survole = c; if (c !== choisi) montrer(c, m, .5); toile.style.cursor = c === choisi ? 'move' : 'pointer'; if (!but.arrivee) but.vise = 0 }
        else { toile.style.cursor = permis(c) ? 'pointer' : ''; const p = estSol(m) && !choisi && sol.sortir(m.point[0], m.point[2], RAYON, .4); if (p) repere(...p, false); else if (!but.arrivee) but.vise = 0 } }
    } else if (outil && !E.c && immobile > .45 && immobile - dt <= .45 && !nuancier.ouvert) {      // au doigt ou au clavier : l'objet que l'on regarde, une fois immobile
      const [c, m] = regardee(), loin = Math.hypot(moi.x - vue[0], moi.z - vue[1]) > .6 || Math.abs(ecart(moi.capVu - vue[2])) > .3; if (c && (c !== montree || loin)) { montrer(c, m, 3.2); montree = c; vue = [moi.x, moi.z, moi.capVu] } }
    if (E.c && !E.dessus && E.c !== choisi && E.c !== survole && !etiquette.querySelector(':focus-visible') && (E.reste -= dt) < 0) montrer(null)
    if (bouge && outil !== 'mouse' && E.c && E.c !== choisi) E.reste = Math.min(E.reste, .5)
  }
  function suivre() {                                                     // étiquette, nuancier et traits suivent la caméra
    if (E.c) { const c = E.c; if (c.noeud && (c.bouge || c.vise || c.tourne)) E.pts = pointsDe(c); const f = cadreDe(E.pts); etiquette.classList.toggle('hors', !f); if (f) caler(etiquette, E, f, E.w, E.h, c.genre === 'couleur' ? 16 : 9, c.genre === 'porte' ? ['dedans'] : c.genre === 'lampe' && E.pts[0].y > SOL + 2.3 ? ['bas', 'haut', 'dedans'] : ['haut', 'bas', 'dedans']) }
    if (nuancier.ouvert) { const f = cadreDe(nuancier.pts); if (f) caler(nuancier, nuancier, f, nuancier.w, nuancier.h, 14, ['haut', 'droite', 'gauche', 'bas', 'fond']); else fermerNuancier() }
    if (choisi) trace(contour, arrondi(choisi.rect))
    if (but.op > .01) trace(rond, cercle(but.x, but.z, .15 * but.taille), but.y)
  }
  const toile = R.renderer.domElement
  function maj(dt, bouge) {
    let vif = animer(dt); etiqueter(dt, bouge)
    if (but.arrivee && !moi.route) { but.arrivee = false; but.vise = 0 }
    const op = but.op, t = but.taille; but.op += (but.vise - but.op) * (1 - Math.exp(-dt / .12)); but.taille += (1 - but.taille) * (1 - Math.exp(-dt / .1)); if (but.op < .01) but.op = 0; if (Math.abs(op - but.op) > .002) rond.style.opacity = but.op
    if (teinteEnCours) { const k = teinteEnCours; k.t = Math.min(1, k.t + dt / .35); const s = k.t * k.t * (3 - 2 * k.t); k.la = k.de.map((a, i) => a + (k.vers[i] - a) * s); R.couleur(k.c.nom, k.la); if (k.t === 1) teinteEnCours = null; vif = true }
    if (nuancier.ouvert && moi.route) fermerNuancier()
    if (bouge || vif || E.c || choisi || nuancier.ouvert || but.op || t !== but.taille) suivre()
    return vif
  }

  return {
    mode(g) { if (g !== 'wheel') outil = g; if (g === 'touch' || g === 'pen') souris = null }, sur, maj, lampes, portes, meubles, cibles, viser, boite: boiteDe, rayon: lancer, gene: c => gene(rect(c), c), aller, agirSur: agir, regler, choisir, ouvrirPorte, montrer, fermer() { choisir(null); fermerNuancier(); montrer(null) },
    get choisi() { return choisi }, etat: () => ({ etiquette: E.c && etiquette.classList.contains('vu') ? premier.textContent : null, nuancier: nuancier.ouvert?.nom ?? null, triangles: grille.triangles }),
    cadrer(w, h, c, m) { L = w; H = h; cadre = c; marges = m; if (E.c) { E.w = etiquette.offsetWidth; E.h = etiquette.offsetHeight } if (nuancier.ouvert) { nuancier.w = nuancier.offsetWidth; nuancier.h = nuancier.offsetHeight } suivre() },
    niveau(n) { N = n; choisir(null); fermerNuancier(); montrer(null); if (n < 2) for (const c of portes) if (c.ouvre !== c.depart) ouvrirPorte(c, c.depart) },      // au niveau 1 on ne touche pas aux portes : elles reprennent leur place de départ
  }
}
