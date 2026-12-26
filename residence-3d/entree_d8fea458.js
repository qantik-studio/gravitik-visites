// Entrer dans l'appartement sans changer de page : la caméra du tour contourne la maison s'il le faut et descend vers la terrasse. L'appartement
// apparaît alors à sa vraie place, dans l'ouverture de la terrasse, puis la remplit : on passe la baie ouverte et on s'arrête dans le séjour.
// Les deux vues ont le même repère (x vers l'est, y vers le haut, z vers le sud, en mètres) et la même caméra pendant le passage.
// tour : ce que splat.js prête { camera, ctl, cv, proche, marque, champ, guider(f), dormir(), reveiller(), nuit() } ; base : dossier de l'appartement.
const ecart = a => a - TOUR * Math.round(a / TOUR), borne = (v, a, b) => Math.min(b, Math.max(a, v)), doux = (a, b, v) => { const t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }, mix = (a, b, t) => a + (b - a) * t, TOUR = 2 * Math.PI
const CENTRE = [10, -3.5], SEUIL = [16.56, 9.6, 17]                        // milieu de la maison ; point où l'on ralentit si l'appartement n'est pas prêt
// [x, y, z, cap, regard vers le haut ou le bas, part du champ de l'appartement]
const DEDANS = [[16.56, 8.5, 10, 0, -.07, .1], [16.56, 7.95, 4.6, 0, -.05, .5], [16.56, 7.74, 1, 0, -.05, .9], [16.6, 7.735, -1.4, .02, -.06, 1], [16.75, 7.735, -2.75, .2, -.08, 1], [17.6, 7.735, -3.25, .75, -.1, 1], [18.6, 7.735, -3.3, 1.17, -.1, 1]]

// courbe douce passant près des points (B-spline cubique), les deux bouts exacts, avec sa longueur
export function courbe(points) {
  const Q = [points[0], points[0], ...points, points.at(-1), points.at(-1)], n = Q.length - 3, m = points[0].length, N = n * 40, P = [], S = [0]
  for (let i = 0; i <= N; i++) {
    const u = Math.min(i / 40, n - 1e-9), k = Math.floor(u), t = u - k, w = [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6]
    P.push(Array.from({ length: m }, (_, j) => w.reduce((s, v, q) => s + v * Q[k + q][j], 0))); if (i) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]))
  }
  return { L: S[N], a(s) { let i = 0, j = N; while (j - i > 1) { const q = (i + j) >> 1; S[q] <= s ? i = q : j = q } const t = borne((s - S[i]) / (S[j] - S[i] || 1), 0, 1); return P[i].map((v, q) => mix(v, P[j][q], t)) } }
}

// du point de vue du visiteur jusqu'au séjour ; cible : ce que le tour regarde
export function trajet(de, cible) {
  const [cx, cz] = CENTRE, r0 = Math.hypot(de.x - cx, de.z - cz), a0 = Math.atan2(de.x - cx, de.z - cz), r1 = Math.hypot(SEUIL[0] - cx, SEUIL[2] - cz); let da = Math.atan2(SEUIL[0] - cx, SEUIL[2] - cz) - a0; da -= TOUR * Math.round(da / TOUR)
  const n = 4 + Math.ceil(Math.abs(da) / .35), pts = []; let avant = null
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = a0 + da * doux(0, 1, t * .5 + .5 * doux(0, 1, t)), r = mix(r0, r1, doux(.1, 1, t)), p = [cx + r * Math.sin(a), mix(de.y, SEUIL[1], doux(.05, 1, t)), cz + r * Math.cos(a)], e = doux(.1, 1, t), q = [mix(cible.x, 16.56, e), mix(cible.y, 7.4, e), mix(cible.z, -3, e)]
    let cap = Math.atan2(p[0] - q[0], p[2] - q[2]); if (avant !== null) cap = avant + (cap - avant) - TOUR * Math.round((cap - avant) / TOUR); avant = cap
    pts.push([...p, cap, Math.atan2(q[1] - p[1], Math.hypot(q[0] - p[0], q[2] - p[2])), 0])
  }
  const tours = TOUR * Math.round(avant / TOUR), c = courbe([...pts, ...DEDANS.map(p => [p[0], p[1], p[2], p[3] + tours, p[4], p[5]])])
  let seuil = c.L; for (let i = 400; i >= 0; i--) if (c.a(c.L * i / 400)[5] > .02) seuil = c.L * i / 400
  return { ...c, seuil, vitesse: allure(c, p => p[5] <= 0 ? 26 : mix(13, 2.5, doux(11, -1.5, p[2])), 2.4) }
}
// vitesse permise en chaque point d'une courbe : au plus vmax(p), et l'on freine toujours assez tôt ; fin : freinage des derniers pas, en m/s²
function allure(c, vmax, fin) {
  const N = 400, V = Array.from({ length: N + 1 }, (_, i) => vmax(c.a(c.L * i / N))), pas = c.L / N; V[N] = .02; for (let i = N - 1; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * (V[i + 1] > 3 ? 11 : fin) * pas))
  return s => { const k = borne(s / pas, 0, N - 1e-6), i = Math.floor(k); return mix(V[i], V[i + 1], k - i) }
}

export function entree(tour, { base, toile, corps = document.body, surProgres }) {
  let visite = null, attend = null, enCours = false, depart = null, chauffe = null, lieu = '', pret = false, loupe = 1
  const { camera, ctl, cv } = tour, FICHE = new URL('interieur.js', base).href, calme = matchMedia('(prefers-reduced-motion: reduce)').matches, souffler = ms => new Promise(ok => setTimeout(ok, ms))
  // les fichiers de l'appartement arrivent dans la mémoire du navigateur pendant que l'on tourne encore autour de la maison ; rien n'est monté sur la carte
  const prechauffer = () => chauffe ??= (async () => {
    const P = await (await fetch(new URL('plan.json', base))).json(), petit = u => tour.telephone ? u.replace(/([^/]+)$/, 'petit/$1') : u
    const L = [tour.telephone ? 'c02_leger.glb' : 'c02.glb', P.lut.fichier, petit(P.dehors.jour), P.collision.fichier, ...P.lumieres.filter(l => l.genre === 'jour').flatMap(l => Object.values(l.cartes ?? {}).map(c => petit(c.f)))]
    await import(FICHE); for (const u of L) await fetch(new URL(u, base)).then(r => r.arrayBuffer())
  })().catch(e => console.warn('préchauffe', e))
  // l'appartement ouvert, caméra posée devant la terrasse, encore invisible. Sur ordinateur, c'est fait d'avance, quand rien ne bouge : le vol part alors sans aucun à-coup
  const ouvrir = progres => attend ??= (async () => {
    const m = await import(FICHE); toile.style.opacity = 0; toile.style.visibility = 'visible'
    const v = await m.ouvrir({ toile, base, niveau: 2, heure: tour.nuit() ? 2 : 0, surSortie: sortir, surProgres: progres, vol: true }); v.R.percer(1); window.__visite = v; v.fov = v.R.camera.fov; poser(v.R.camera, [16.56, 7.9, 4, 0, -.05], v.fov); v.R.piece(lieu = 'terrasse'); v.R.tout?.(); v.guider(() => {}); toile.style.visibility = 'hidden'; await souffler(50); pret = true; return v
  })().catch(e => { attend = null; throw e })
  // téléphone : monter l'appartement occupe le processeur. Le tour s'arrête de dessiner et son image s'approche doucement toute seule (c'est l'écran qui l'agrandit, sans saccade) ; le vol reprend cette loupe là où elle en est
  const approcher = () => { tour.dormir(); cv.style.transformOrigin = '50% 50%'; cv.style.transition = 'transform 5s cubic-bezier(.3, .1, .5, 1)'; cv.style.transform = 'scale(1.22)' }
  const reprendre = () => { loupe = new DOMMatrix(getComputedStyle(cv).transform).a || 1; cv.style.transition = cv.style.transform = cv.style.transformOrigin = ''; camera.zoom = loupe; camera.updateProjectionMatrix(); tour.guider(() => {}); tour.reveiller() }
  function poser(cam, [x, y, z, cap, haut], fov) { cam.position.set(x, y, z); cam.rotation.set(haut, cap, 0, 'YXZ'); if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix() } cam.updateMatrixWorld() }
  // place des deux caméras à la distance s du trajet ; dedans : vrai quand on ne voit plus que l'appartement
  function placer(T, s, retour = false) {
    const p = T.a(s), z = p[2], loin = doux(24, 13, z), fov = mix(depart.fov, visite?.fov ?? depart.fov, p[5]); if (loupe > 1 && !retour) { camera.zoom = mix(1, loupe, 1 - doux(0, .8, s / T.seuil)); camera.updateProjectionMatrix() } poser(camera, p, fov); tour.proche.set(mix(8, .6, loin), mix(13, 1.6, loin)); tour.marque(); if (!visite) return false
    const ici = z < -1 ? 'sejour' : 'terrasse', k = doux(.3, -1.4, z); if (retour && z < -2.75) { lieu = ''; visite.R.piece(visite.R.plan.pieces[visite.R.pieceDe(visite.R.camera.position)].id) } else if (ici !== lieu) visite.R.piece(lieu = ici)      // l'œil s'habitue à la lumière du séjour avant d'y entrer
    poser(visite.R.camera, p, fov); toile.style.opacity = doux(11, 6, z); visite.R.percer(1 - k); return k >= 1
  }

  async function entrer() {
    if (enCours) return; enCours = true; ctl.enabled = false; corps.classList.add('vol'); depart = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov }
    const T = depart.T = trajet(camera.position, ctl.target); let s = 0, v = 0, dort = false, arriver; const arrive = new Promise(ok => { arriver = ok })
    const pas = dt => {
      dt = Math.min(dt, .05); const but = visite ? T.L : T.seuil, vm = calme && visite ? 1e6 : Math.min(T.vitesse(s), visite ? 1e6 : Math.sqrt(14 * Math.max(0, but - s)) + .15)
      v = calme && visite ? 1e6 : v + borne(vm - v, -30 * dt, 14 * dt); s = Math.min(s + Math.max(v, 0) * dt, visite ? T.L : T.seuil + 1.5)
      if (placer(T, s) && !dort) { dort = true; tour.dormir() }
      if (s >= T.L - .004) arriver(T.a(T.L))
    }
    loupe = 1; if (tour.telephone && !pret) approcher(); else tour.guider(dt => { if (!visite) pas(dt) })      // ordinateur : tant que l'appartement n'est pas là, le tour mène ; ensuite c'est lui
    try { const v = await ouvrir(surProgres); if (tour.telephone && cv.style.transform) reprendre(); toile.style.visibility = 'visible'; visite = v; v.guider(pas) } catch (e) { cv.style.transition = cv.style.transform = ''; tour.guider(null); tour.reveiller(); throw e }
    const p = await arrive; visite.guider(null); Object.assign(visite.marche.moi, { x: p[0], z: p[2], cap: p[3], capVu: p[3], penche: p[4], pencheVu: p[4], vx: 0, vz: 0, vCap: 0, vPenche: 0 }); visite.marche.placer()
    corps.classList.remove('vol'); corps.classList.add('dedans'); tour.guider(null); enCours = false; if (navigator.deviceMemory < 4) tour.liberer(); visite.bienvenue(); toile.focus({ preventScroll: true }); history.pushState({ dedans: 1 }, '')
  }
  // retour au jardin : de l'endroit où se trouve le visiteur, on rejoint la baie en contournant murs et meubles, puis on refait le vol à l'envers, sans jamais couper
  async function sortir(parLeNavigateur = false) {
    if (enCours || !corps.classList.contains('dedans')) return; if (!parLeNavigateur && history.state?.dedans) { history.back(); return }
    if (tour.perdu()) { location.reload(); return }
    const { moi, sol } = visite.marche, T = depart.T, zj = borne(moi.z + .35, -1.9, -.2); let sj = T.L; while (T.a(sj)[2] < zj) sj -= .02; const J = T.a(sj), P = sol.chemin(moi.x, moi.z, J[0], J[2]), bout = P?.at(-1); if (!bout || Math.hypot(bout[0] - J[0], bout[1] - J[2]) > .5) { location.reload(); return }      // porte fermée derrière soi : on rouvre le tour
    enCours = true; corps.classList.add('vol'); corps.classList.remove('dedans'); moi.arreter(); if ((visite.heure > .5) !== tour.nuit()) visite.passer(tour.nuit() ? 2 : 0, 1.6)
    const cap = moi.capVu + ecart(J[3] - moi.capVu), tours = cap - J[3], l = [0]; for (let i = 1; i < P.length; i++) l.push(l[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); const dedans = l.at(-1), pts = [[moi.x, J[1], moi.z, moi.capVu, moi.pencheVu, 1]]
    for (let k = 1, n = Math.round(dedans / .55); k < n; k++) { const q = dedans * k / n, i = l.findIndex(x => x >= q), u = (q - l[i - 1]) / (l[i] - l[i - 1] || 1), e = doux(0, 1, k / n); pts.push([mix(P[i - 1][0], P[i][0], u), J[1], mix(P[i - 1][1], P[i][1], u), mix(moi.capVu, cap, e), mix(moi.pencheVu, J[4], e), 1]) }
    for (let s = sj, d = .5; s > 0; s -= d, d = Math.min(2.6, d * 1.12)) { const p = T.a(s); p[3] += tours; pts.push(p) } const p0 = T.a(0); p0[3] += tours; pts.push(p0)
    const c = courbe(pts), v0 = allure(c, p => p[5] <= 0 ? 26 : mix(14, p[2] > -2.6 ? 3 : 3.4, doux(11, -1.5, p[2])), 9); let s = 0, v = 0, arriver; const arrive = new Promise(ok => { arriver = ok })
    visite.guider(dt => {
      dt = Math.min(dt, .05); const z = c.a(s)[2]; v += borne(v0(s) - v, -30 * dt, (z < -1.5 ? 4 : 12) * dt); s = Math.min(c.L, s + Math.max(v, .02) * dt); if (c.a(Math.min(c.L, s + 1.2))[2] > -1.9) tour.reveiller()
      placer(c, s, true); if (s >= c.L - .02) arriver()
    })
    tour.guider(() => {}); await arrive; visite.guider(() => {}); toile.style.visibility = 'hidden'; tour.guider(null); camera.position.copy(depart.p); camera.quaternion.copy(depart.q); camera.fov = depart.fov; camera.updateProjectionMatrix(); tour.proche.set(8, 13); ctl.enabled = true; corps.classList.remove('vol'); enCours = false; tour.marque()
  }
  addEventListener('popstate', () => sortir(true))
  return { entrer, sortir, prechauffer, essai: { trajet, placer, get depart() { return depart } }, preparer: () => prechauffer().then(() => ouvrir()), get visite() { return visite }, get enCours() { return enCours } }
}
