// Entrer dans l'appartement sans changer de page : la caméra du tour contourne la maison s'il le faut et descend vers la terrasse. L'appartement
// apparaît alors à sa vraie place, dans l'ouverture de la terrasse, puis la remplit : on passe la baie ouverte et on s'arrête dans le séjour.
// Les deux vues ont le même repère (x vers l'est, y vers le haut, z vers le sud, en mètres) et la même caméra pendant le passage.
// Entre le bord de la terrasse et le séjour, un film calculé d’avance sur la même courbe couvre le passage : à chaque image du film,
// le tour et l'appartement se placent exactement comme elle, et l'on fond de l'un à l'autre sans que rien ne bouge. Sans film (nuit, réseau lent), le passage se fait en direct.
// tour : ce que splat.js prête { camera, ctl, cv, proche, marque, mener(oui), image(), dormir(), reveiller(), nuit(), perdu() } ; base : dossier de l'appartement ;
// film : { ips, reste: [mètres restants jusqu'au séjour à chaque image], debout: {aller, retour}, couche: {aller, retour} }, toileFilm : la toile où il se dessine.
const ecart = a => a - TOUR * Math.round(a / TOUR), borne = (v, a, b) => Math.min(b, Math.max(a, v)), doux = (a, b, v) => { const t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }, mix = (a, b, t) => a + (b - a) * t, TOUR = 2 * Math.PI
const CENTRE = [10, -3.5], SEUIL = [16.56, 10.1, 20]                      // milieu de la maison ; le point où tous les trajets se rejoignent, face à la terrasse : à moins de 16,3 m, la courbe est la même pour tous, et le film peut la suivre
// [x, y, z, cap, regard vers le haut ou le bas, part du champ de l'appartement]
const DEDANS = [[16.56, 9.6, 17, 0, -.1096, 0], [16.56, 8.5, 10, 0, -.07, .1], [16.56, 7.95, 4.6, 0, -.05, .5], [16.56, 7.74, 1, 0, -.05, .9], [16.6, 7.735, -1.4, .02, -.06, 1], [16.75, 7.735, -2.75, .2, -.08, 1], [17.6, 7.735, -3.25, .75, -.1, 1], [18.6, 7.735, -3.3, 1.17, -.1, 1]]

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
  let large = c.L; while (large > 0 && c.a(large)[2] < 17) large -= .05      // dès 17 m de la terrasse, on a déjà le champ de vision de l'appartement
  return { ...c, seuil, large, vitesse: allure(c, p => p[5] <= 0 ? 40 : mix(13, 2.5, doux(11, -1.5, p[2])), 2.4, .02, 0, 18) }
}
// Le visiteur attend un départ immédiat et un trajet court : on vole deux fois plus vite que les poses du film (le film garde une image sur deux), sans dépasser au loin 40 m/s, ou plus s'il faut contourner la maison : de partout, on est dedans en quatre secondes environ ; on se pose un peu plus doucement.
const FONDU = 18, ELAN = 2, POSE = 1.5, pointe = L => borne(40 * (L / 50) ** .8, 40, 78)
// vitesse permise en chaque point d'une courbe : au plus vmax(p), et l'on freine toujours assez tôt ; fin : freinage des derniers pas, en m/s²
function allure(c, vmax, fin, arrivee = .02, virage = 0, frein = 11) {      // frein : freinage au loin, en m/s² ; virage : vitesse de rotation à ne pas dépasser, en radians par seconde
  const N = 400, V = Array.from({ length: N + 1 }, (_, i) => vmax(c.a(c.L * i / N))), pas = c.L / N; if (virage) for (let i = 0; i < N; i++) { const a = c.a(pas * i), b = c.a(pas * (i + 1)); V[i] = Math.min(V[i], virage * pas / Math.max(1e-6, Math.abs(b[3] - a[3]))) } V[N] = arrivee; for (let i = N - 1; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * (V[i + 1] > 3 ? frein : fin) * pas))
  return s => { const k = borne(s / pas, 0, N - 1e-6), i = Math.floor(k); return mix(V[i], V[i + 1], k - i) }
}

// le film : une vidéo par sens et par forme d'écran, dessinée image par image sur une toile, en remplissant l'écran comme la page
function cinema(fiche, toile, camera) {
  if (!fiche || !toile || !('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return null
  const pretes = {}, c = toile.getContext('2d', { alpha: false }), cle = sens => (camera.aspect <= 1 ? 'debout' : 'couche') + '/' + sens
  function charger(sens) {
    const k = cle(sens), [forme] = k.split('/'), u = fiche[forme]?.[sens]; if (!u || pretes[k]) return pretes[k]?.p
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' }), o = pretes[k] = { v, pret: false }; v.setAttribute('playsinline', ''); v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none'
    return o.p = fetch(new URL(u, location.href)).then(r => { if (!r.ok) throw r.status; return r.blob() }).then(b => { v.src = URL.createObjectURL(new Blob([b], { type: 'video/mp4' })); document.body.append(v); v.load(); return new Promise((ok, non) => { v.onloadeddata = ok; v.onerror = non }) }).then(() => { o.pret = true }).catch(e => { console.warn('film', e); delete pretes[k] })
  }
  // une première image décodée d'avance : le départ est immédiat
  const amorcer = sens => { const o = pretes[cle(sens)]; if (o?.pret && !o.chaud) { o.chaud = true; o.v.play().then(() => { if (!o.lance) { o.v.pause(); o.v.currentTime = 0 } }).catch(() => { o.pret = false }) } }
  function dessiner(v) {
    const W = v.videoWidth, H = v.videoHeight, a = camera.aspect, l = a < W / H ? H * a : W, h = a < W / H ? H : W / a; if (toile.width !== Math.round(l) || toile.height !== Math.round(h)) { toile.width = Math.round(l); toile.height = Math.round(h) }
    c.drawImage(v, (W - l) / 2, (H - h) / 2, l, h, 0, 0, toile.width, toile.height)
  }
  function lancer(sens) {
    const o = pretes[cle(sens)]; if (!o?.pret) return null; o.lance = true; const v = o.v, f = { k: -1, vu: performance.now(), fin: false, arreter() { f.fin = true; v.pause(); o.lance = o.chaud = false; v.currentTime = 0; toile.style.visibility = 'hidden' } }
    const image = (_, m) => { if (f.fin) return; dessiner(v); f.k = Math.min(fiche.reste.length - 1, Math.round(m.mediaTime * fiche.ips)); f.vu = performance.now(); v.requestVideoFrameCallback(image) }
    v.requestVideoFrameCallback(image); v.play().catch(() => { f.fin = true }); return f
  }
  return { charger, amorcer, lancer, pret: sens => !!pretes[cle(sens)]?.pret, toile, reste: fiche.reste, ips: fiche.ips }
}

export function entree(tour, { base, toile, corps = document.body, film: fiche = null, toileFilm = null }) {
  let visite = null, attend = null, enCours = false, depart = null, chauffe = null, lieu = ''
  const { camera, ctl, cv } = tour, FICHE = new URL('interieur.js', base).href, calme = matchMedia('(prefers-reduced-motion: reduce)').matches, souffler = ms => new Promise(ok => setTimeout(ok, ms)), cine = calme ? null : cinema(fiche, toileFilm, camera)
  const tan = d => Math.tan(d * Math.PI / 360), champDedans = () => 360 / Math.PI * Math.atan(camera.aspect > 1 ? Math.min(tan(56), tan(84) / camera.aspect) : Math.min(tan(78), tan(62) / camera.aspect))      // le même que champ() dans l'appartement (marche.js)
  // les fichiers de l'appartement et le film arrivent dans la mémoire du navigateur pendant que l'on tourne encore autour de la maison ; rien n'est monté sur la carte.
  // suivre(part) : l'avancée réelle, en octets reçus
  const prechauffer = (suivre = () => {}) => chauffe ??= (async () => {
    const P = await (await fetch(new URL('plan.json', base))).json(), petit = u => tour.telephone ? u.replace(/([^/]+)$/, 'petit/$1') : u
    const L = [tour.telephone ? 'c02_leger.glb' : 'c02.glb', P.lut.fichier, petit(P.dehors.jour), P.dehors.relief?.fichier, P.collision.fichier, ...P.lumieres.filter(l => l.genre === 'jour').flatMap(l => Object.values(l.cartes ?? {}).map(c => petit(c.f)))].filter(Boolean)
    const poids = L.map(() => 3e5), recus = L.map(() => 0), dire = () => suivre(recus.reduce((a, b) => a + b, 0) / poids.reduce((a, b) => a + b, 0))
    const lire = async (u, i) => { const r = await fetch(new URL(u, base)); if (!r.ok) throw Error(u + ' : ' + r.status); poids[i] = Math.max(+r.headers.get('content-length') || 0, 1e5); if (r.body?.getReader) for (const l = r.body.getReader(); ;) { const { done, value } = await l.read(); if (done) break; recus[i] = Math.min(poids[i], recus[i] + value.length); dire() } else await r.arrayBuffer(); recus[i] = poids[i]; dire() }
    const film = cine?.charger('aller'); await Promise.all([import(FICHE), ...L.map(lire)]); await Promise.race([film, souffler(5000)])      // sans film, le passage se fait en direct : on ne l'attend pas plus longtemps
  })().catch(e => { chauffe = null; throw e })
  // l'appartement ouvert, caméra posée devant la terrasse, encore invisible. Sur ordinateur, c'est fait d'avance, quand rien ne bouge : le vol part alors sans aucun à-coup
  const ouvrir = progres => attend ??= (async () => {
    const m = await import(FICHE); toile.style.opacity = 0; toile.style.visibility = 'visible'
    const v = await m.ouvrir({ toile, base, niveau: 2, heure: tour.nuit() ? 2 : 0, surSortie: sortir, surProgres: progres, vol: true }); v.R.percer(1); window.__visite = v; poser(v.R.camera, [16.56, 7.9, 4, 0, -.05], champDedans()); v.R.piece(lieu = 'terrasse'); v.R.tout?.(); v.guider(() => {}); toile.style.visibility = 'hidden'; await souffler(50); return visite = v
  })().catch(e => { attend = null; throw e })
  function poser(cam, [x, y, z, cap, haut], fov) { cam.position.set(x, y, z); cam.rotation.set(haut, cap, 0, 'YXZ'); if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix() } cam.updateMatrixWorld() }
  // place des deux caméras. part : 0 au départ, 1 à moins de 12 m de la terrasse ; direct : l'appartement se fond dans le tour (sans film)
  function placer(p, part, { direct = true, retour = false } = {}) {
    const z = p[2], fov = mix(depart.fov, champDedans(), part);
    poser(camera, p, fov); tour.proche.set(mix(8, .6, part), mix(13, 1.6, part)); tour.marque(); poser(visite.R.camera, p, fov); if (!direct) return false
    const ici = z < -1 && part >= 1 ? 'sejour' : 'terrasse', k = part < 1 ? 0 : doux(.3, -1.4, z); if (retour && z < -2.75) { lieu = ''; visite.R.piece(visite.R.plan.pieces[visite.R.pieceDe(visite.R.camera.position)].id) } else if (ici !== lieu) visite.R.piece(lieu = ici)      // l'œil s'habitue à la lumière du séjour avant d'y entrer
    toile.style.opacity = part < 1 ? 0 : doux(11, 6, z); visite.R.percer(1 - k); return k >= 1
  }
  // un vol le long de C { L, a(s), part(s), vitesse(s) }, d'un seul trait. sens : le film à passer ; places : l'endroit de C où se trouve chacune de ses images
  function voler(C, sens, places, retour) {
    return new Promise(arriver => {
      let s = 0, v = 0, f = null, decal = null, voile = 0, etat = places && cine?.pret(sens) ? 'attend' : 'direct', dort = false; const n = places?.length, avecFilm = etat === 'attend', T0 = performance.now()
      const cacher = x => { if (x !== dort) { dort = x; x ? tour.dormir() : tour.reveiller() } }, dedans = () => { visite.R.percer(0); visite.R.piece(lieu = 'sejour'); toile.style.opacity = 1 }
      if (retour) dort = true
      visite.guider(dt => {
        dt = Math.min(dt, .05); const vm = calme ? 1e6 : C.vitesse(s); v = calme ? 1e6 : v + borne(vm - v, -160 * dt, 80 * dt); let sv = Math.min(C.L, s + Math.max(v, .02) * dt)
        if (etat === 'attend' && sv >= places[0] - v * .07) { f = cine.lancer(sens); etat = f ? 'film' : 'direct' }
        if (etat === 'film') {
          const tard = performance.now() - f.vu
          if (f.fin || tard > 260) { etat = 'panne'; cacher(false) }                                    // la vidéo s'arrête : on continue en direct
          else if (f.k >= 0) {
            const sf = places[f.k]; if (decal === null) decal = sv - sf; else decal -= Math.sign(decal) * Math.min(Math.abs(decal), .35 * Math.max(v, 1) * dt); sv = Math.max(s, sf + decal); if (Math.abs(decal) < 1e-3) { decal = 0; sv = sf }
            const i = borne(f.k, 1, n - 2); v = (places[i + 1] - places[i - 1]) / 2 * cine.ips                  // en sortant du film, la caméra garde sa vitesse
            if (f.k >= n - 1) { etat = 'direct'; voile = 0; f.arreter() } else if (f.k > n - FONDU) voile = Math.min(voile, 1 - doux(n - FONDU, n - 2, f.k)); else if (!decal) voile = Math.min(1, voile + dt / .15)
          }
        }
        if (etat === 'panne') { voile = Math.max(0, voile - dt / .15); if (!voile) { f.arreter(); etat = 'direct' } }
        s = sv; const p = C.a(s), part = C.part(s), couvert = voile >= 1, apres = f && etat !== 'film' && etat !== 'panne'
        // sous le film opaque, l'un s'endort et l'autre se prépare à la place exacte où il apparaîtra
        if (avecFilm && etat !== 'panne') {
          const cote = retour ? (f && (couvert || f.k > n - 40 || apres) ? 'tour' : 'dedans') : (f && (couvert || f.k > n - 40 || apres) ? 'dedans' : 'tour')
          if (cote === 'dedans') { if (!retour || !f) { if (lieu !== 'sejour' && (!retour || p[2] > -2.75)) dedans(); else if (!retour) toile.style.opacity = 1 } if (!retour) cacher(true) } else { toile.style.opacity = 0; cacher(retour && f.k < n - 45 && !apres) }
          if (!(couvert && f.k > 24 && f.k < n - 24) || f.k % 6 === 0) placer(p, part, { direct: false })
        } else if (retour) { if (C.a(Math.min(C.L, s + 1.2))[2] > -1.9) cacher(false); placer(p, part, { retour }) } else cacher(placer(p, part))
        if (cine) { cine.toile.style.visibility = voile > 0 ? 'visible' : 'hidden'; cine.toile.style.opacity = voile }
        if (!dort) tour.image()
        if (s >= C.L - .004) { f && !f.fin && f.arreter(); arriver(p) }
      })
    })
  }

  async function entrer() {
    if (enCours || !visite) return; enCours = true; ctl.enabled = false; corps.classList.add('vol'); depart = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov }
    const T = depart.T = trajet(camera.position, ctl.target); T.part = s => doux(0, T.large, s); const lente = T.vitesse, pose = T.L - (cine?.reste.at(-1) ?? 3); T.vitesse = s => Math.min(pointe(T.L), lente(s) * mix(ELAN, POSE, doux(pose, T.L, s))); if (!tour.nuit()) cine?.amorcer('aller')
    tour.mener(true); tour.reveiller(); tour.image(); toile.style.opacity = 0; toile.style.visibility = 'visible'
    const p = await voler(T, 'aller', tour.nuit() ? null : cine?.reste.map(r => T.L - r)); tour.dormir(); visite.R.percer(0); toile.style.opacity = 1
    visite.guider(null); Object.assign(visite.marche.moi, { x: p[0], z: p[2], cap: p[3], capVu: p[3], penche: p[4], pencheVu: p[4], vx: 0, vz: 0, vCap: 0, vPenche: 0 }); visite.marche.placer()
    corps.classList.remove('vol'); corps.classList.add('dedans'); enCours = false; if (navigator.deviceMemory < 4) tour.liberer(); visite.bienvenue(); toile.focus({ preventScroll: true }); history.pushState({ dedans: 1 }, ''); setTimeout(() => cine?.charger('retour'), 1500)
    const veille = setInterval(() => { if (!corps.classList.contains('dedans')) clearInterval(veille); else if (visite.heure > .5) { clearInterval(veille); tour.assombrir() } }, 500)      // le jardin de nuit arrive dès que l'on allume dedans
  }
  // retour au jardin : de l'endroit où se trouve le visiteur, on rejoint la baie en contournant murs et meubles, puis on refait le vol à l'envers, sans jamais couper
  async function sortir(parLeNavigateur = false) {
    if (enCours || !corps.classList.contains('dedans')) return; if (!parLeNavigateur && history.state?.dedans) { history.back(); return }
    if (tour.perdu()) { location.reload(); return }
    tour.fixer(visite.heure > .5)      // on ressort à l'heure où l'on était dedans
    const { moi, sol } = visite.marche, T = depart.T, avecFilm = cine?.pret('retour') && !tour.nuit() && visite.heure < .5 && moi.z < -2.1; let s1 = T.L; const zj = avecFilm ? -9 : borne(moi.z + .35, -1.9, -.2)
    if (avecFilm) s1 = T.L - cine.reste.at(-1); else while (T.a(s1)[2] < zj) s1 -= .02
    const J = T.a(s1), I = T.a(Math.min(T.L, s1 + .8)), par = moi.z < I[2] ? I : J, P = sol.chemin(moi.x, moi.z, par[0], par[2]), bout = P?.at(-1); if (!bout || Math.hypot(bout[0] - par[0], bout[1] - par[2]) > .5) { location.reload(); return }      // porte fermée derrière soi : on rouvre le tour
    enCours = true; corps.classList.add('vol'); corps.classList.remove('dedans'); moi.arreter(); if ((visite.heure > .5) !== tour.nuit()) visite.passer(tour.nuit() ? 2 : 0, 1.6); if (avecFilm) cine.amorcer('retour')
    const cap = moi.capVu + ecart(J[3] - moi.capVu), l = [0]; for (let i = 1; i < P.length; i++) l.push(l[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); const long = l.at(-1), pts = [[moi.x, J[1], moi.z, moi.capVu, moi.pencheVu, 1]]
    for (let k = 1, n = Math.max(1, Math.round(long / .55)); k < n; k++) { const q = long * k / n, i = l.findIndex(x => x >= q), u = (q - l[i - 1]) / (l[i] - l[i - 1] || 1), e = doux(0, 1, k / n); pts.push([mix(P[i - 1][0], P[i][0], u), J[1], mix(P[i - 1][1], P[i][1], u), mix(moi.capVu, cap, e), mix(moi.pencheVu, J[4], e), 1]) }
    const tours = cap - J[3]; if (par === I) for (const d of [.8, .4]) { const p = T.a(Math.min(T.L, s1 + d)); p[3] = cap + ecart(p[3] - J[3]) * .5; pts.push(p) } const fin = J.slice(); fin[3] = cap; pts.push(fin)
    const c = courbe(pts), va = allure(c, () => 5, 12, 5, 3), vb = allure({ L: s1, a: s => T.a(s1 - s) }, p => p[5] <= 0 ? pointe(T.L) : ELAN * mix(14, 3, doux(11, -1.5, p[2])), 20, .02, 0, 24)
    const C = { L: c.L + s1, a: s => { if (s < c.L) return c.a(s); const p = T.a(s1 - (s - c.L)); p[3] += tours; return p }, part: s => s < c.L ? 1 : doux(0, T.large, s1 - (s - c.L)), vitesse: s => s < c.L ? va(s) : vb(s - c.L) }
    await voler(C, 'retour', avecFilm ? cine.reste.map(r => C.L - (T.L - r)).reverse() : null, true); visite.guider(() => {}); toile.style.visibility = 'hidden'; camera.position.copy(depart.p); camera.quaternion.copy(depart.q); camera.fov = depart.fov; camera.updateProjectionMatrix(); tour.proche.set(8, 13); tour.mener(false); ctl.enabled = true; corps.classList.remove('vol'); enCours = false; tour.marque()
  }
  addEventListener('popstate', () => sortir(true))
  // contrôle : la page à une place exacte du trajet, à comparer au film
  const essai = { placer(z, direct = true) { const T = depart.T; let s = T.L; while (s > 0 && T.a(s)[2] < z) s -= .002; tour.mener(true); tour.reveiller(); visite.guider(() => { placer(T.a(s), T.part(s), { direct }); if (!direct) { visite.R.percer(0); visite.R.piece('sejour'); toile.style.opacity = 1 } tour.image() }); return T.a(s) }, get depart() { return depart } }
  // l'heure de l'appartement suit celle du tour, avant de voler : ses lampes et son ciel arrivent pendant que l'on est encore dehors
  async function accorder() { const h = tour.nuit() ? 2 : 0; if (!visite || enCours || Math.abs(visite.heure - h) < .01) return; visite.passer(h, .001); visite.avancer(.02); if (h) await Promise.race([visite.R.suite, souffler(9000)]); visite.R.tout?.() }
  // prêt à voler : tout est reçu, monté sur la carte, à la bonne heure. progres(part) va de 0 à 1
  const preparer = (progres = () => {}) => prechauffer(p => progres(.7 * p)).then(() => ouvrir(p => progres(.7 + .29 * p))).then(accorder).then(() => progres(1))
  return { entrer, sortir, prechauffer, cine, essai, preparer, accorder, get visite() { return visite }, get enCours() { return enCours } }
}
