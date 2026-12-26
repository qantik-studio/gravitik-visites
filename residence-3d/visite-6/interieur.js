// Visite libre de l'appartement. ouvrir() réunit l'image (rendu.js), la marche (marche.js) et les objets (gestes.js), et pose l'interface par-dessus la toile.
import { creerRendu } from './rendu.js'
import { creerMarche } from './marche.js'
import { creerGestes } from './gestes.js'

const VOIR = ['Voir le jour', 'Voir le soir', 'Voir la nuit'], DIRE = ['Il fait jour', 'Le soir tombe', 'Il fait nuit'], FINITIONS = ['Commercialisation', 'Signature'], PASSAGE = 2.6
// Lampes qui s'allument d'elles-mêmes, comme quand on rentre chez soi : [lampe, intensité, secondes après le début du passage].
const RENTREE = { 1: [['arc', .8, 1.5], ['suspension', .55, 2]], 2: [['arc', .85, 1.1], ['suspension', .65, 1.75], ['chevet', .6, 2.3], ['appliques', .4, 2.75]] }
const SOMBRES = ['bains']                                                 // une petite fenêtre au nord ne suffit pas : leur lampe accueille le visiteur à toute heure
const AIDES = {
  debut: t => t ? 'Touchez le sol pour avancer, une lampe pour l’allumer' : 'Cliquez sur le sol pour avancer, sur une lampe pour l’allumer',
  dose: t => t ? 'Restez appuyé sur la lampe pour doser sa lumière' : 'Restez cliqué sur la lampe pour doser sa lumière', meuble: () => 'Glissez-le pour le déplacer' }
const INTERFACE = `<svg class="int-sol" aria-hidden="true"><path class="contour"/><path class="ici"/></svg>
<div class="int-voile"></div>
<div class="int-etiquette"><button type="button"></button><button type="button" hidden></button></div>
<div class="int-jauge" aria-hidden="true"><i></i><b></b></div>
<div class="int-nuancier" role="group"><h2></h2><div></div><p></p></div>
<p class="int-aide" role="status"></p>
<div class="int-actions"><button type="button" class="fort"></button><button type="button"></button></div>
<p class="int-dit" aria-live="polite"></p>`

// toile : le canevas ; base : dossier de l'appartement ; niveau : 1 « Commercialisation » ou 2 « Signature » ; surSortie : retour au jardin.
// En plus : heure (0 jour, 1 soir, 2 nuit), comparer (les deux boutons changent la finition), surProgres(part chargée, de 0 à 1).
export async function ouvrir({ toile, base = new URL('./', import.meta.url).href, niveau = 2, surSortie, heure = 0, comparer = false, surProgres, vol = false }) {
  const fin = new AbortController(), { signal } = fin, tactile = matchMedia('(pointer: coarse)').matches, telephone = tactile && Math.min(screen.width, screen.height) < 600, calme = matchMedia('(prefers-reduced-motion: reduce)').matches
  const STYLE = new URL('./interieur.css', import.meta.url).href
  const style = [...document.styleSheets].some(s => s.href === STYLE) ? null : new Promise(ok => document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: STYLE, onload: ok, onerror: ok })))
  const [R] = await Promise.all([creerRendu({ toile, base, niveau, telephone, surProgres, vol }), style])

  const calque = Object.assign(document.createElement('div'), { className: 'int', innerHTML: INTERFACE }), $ = s => calque.querySelector(s); toile.after(calque); toile.classList.add('int-toile'); if (toile.tabIndex < 0) toile.tabIndex = 0
  const [bouton1, bouton2] = $('.int-actions').children, aide = $('.int-aide'), dit = $('.int-dit'), vues = new Set()
  const dire = t => { dit.textContent = t }
  function aider(cle) {                                                   // une phrase à la fois, chacune une seule fois
    if (calque.classList.contains('arret') || (cle && (vues.has(cle) || signal.aborted))) return
    calque.classList.toggle('aide', !!cle); if (cle) { vues.add(cle); aide.textContent = AIDES[cle](tactile); clearTimeout(aider.t); aider.t = setTimeout(aider, 7000) }
  }

  // ---- marche et objets
  const sur = {}, marche = await creerMarche({ R, toile, base, telephone, calme, signal, sur })
  const auto = new Set(), gestes = creerGestes({ R, marche, calque, calme, signal, dire, aider, fondu, surLampe: id => auto.delete(id) })
  Object.assign(sur, gestes.sur, { geste(genre) { aider(); vues.add('debut'); gestes.mode(genre) }, piece: p => { dire(p.nom); accueillir(p) } })
  // Qui préfère éviter les animations change de place par un fondu, sans traverser la pièce.
  function fondu(f) {
    R.rendre(0); const c = Object.assign(document.createElement('canvas'), { className: 'int-fondu', width: toile.width, height: toile.height }); c.getContext('2d').drawImage(toile, 0, 0); toile.after(c)
    f(); reveiller(); requestAnimationFrame(() => requestAnimationFrame(() => { c.style.opacity = 0; setTimeout(() => c.remove(), 400) }))
  }

  // ---- l'heure : jour, soir, nuit
  let horloge = 0, prevu = []; const accueillies = new Set()
  const plusTard = (s, f) => prevu.push({ t: horloge + s, f }), dernier = () => niveau > 1 ? 2 : 1
  function passer(h, duree = calme ? 1.2 : PASSAGE) {
    heure = h; prevu = []; accueillies.clear(); R.heure(h, duree); dire(DIRE[h]); boutons(); reveiller(); const k = duree / PASSAGE
    if (h === 0) [...auto].filter(id => !SOMBRES.includes(gestes.lampes.find(l => l.id === id)?.piece)).forEach((id, i) => plusTard((.7 + .15 * i) * k, () => { auto.delete(id); R.lampe(id, { allumee: false }) }))
    else for (const [id, force, t] of RENTREE[h]) for (const l of gestes.lampes) {
      if (niveau > 1 ? l.id !== id : l.piece !== 'sejour') continue        // premier niveau : toute la pièce ensemble
      plusTard(t * k, () => seule(l, niveau > 1 ? force : 1)) }
  }
  const seule = (l, intensite) => { if (R.etatLampe(l.id).allumee) return; auto.add(l.id); R.lampe(l.id, { allumee: true, intensite }) }
  // Une pièce sombre même de jour, ou une pièce éteinte la nuit : la première fois que l'on y entre, sa lampe s'allume doucement, comme avec un détecteur de présence.
  function accueillir(p) {
    if (accueillies.has(p.id) || (heure < 2 && !SOMBRES.includes(p.id))) return
    accueillies.add(p.id); const l = gestes.lampes.filter(l => l.piece === p.id), prevues = (RENTREE[heure] ?? []).map(([id]) => id)
    if (!l.some(l => R.etatLampe(l.id).allumee || prevues.includes(l.id))) for (const c of niveau > 1 ? l.slice(0, 1) : l) plusTard(.25, () => seule(c, niveau < 2 ? 1 : heure > 1 ? .6 : .85))
  }

  // La lampe d'une pièce sombre s'allume à l'approche, à moins de deux mètres : on n'entre jamais dans une pièce grise.
  const sombres = R.plan.pieces.filter(p => SOMBRES.includes(p.id))
  function approcher({ x, z }) { for (const p of sombres) if (!accueillies.has(p.id)) { const [[ax, , az], [bx, , bz]] = p.boite; if (Math.hypot(Math.max(ax - x, 0, x - bx), Math.max(az - z, 0, z - bz)) < 1.9) accueillir(p) } }

  // ---- la finition, changée sur place
  let gardees = null, nuit = false                                         // ce que l'on retrouve en revenant à la finition Signature
  async function finition(n) {
    if (n === niveau) return
    niveau = n; gestes.niveau(n); boutons()
    if (n < 2) { gardees = gestes.lampes.map(l => [l.id, { ...R.etatLampe(l.id) }]); for (const l of gestes.lampes) R.lampe(l.id, { allumee: gestes.lampes.some(o => o.piece === l.piece && R.etatLampe(o.id).allumee), intensite: 1, teinte: 'chaude' }) }
    else if (gardees) for (const [id, e] of gardees) R.lampe(id, e)
    if (heure > dernier()) { nuit = true; passer(1, 1) } else if (n > 1 && nuit) { nuit = false; passer(2, 1) } dire(FINITIONS[n - 1]); reveiller(); await R.niveau(n); reveiller()
  }

  // ---- les deux boutons
  function boutons() {
    const poser = (b, t, fort) => { b.textContent = t; b.classList.toggle('fort', fort) }
    if (comparer) [bouton1, bouton2].forEach((b, i) => { poser(b, FINITIONS[i], niveau === i + 1); b.setAttribute('aria-pressed', niveau === i + 1) })
    else { poser(bouton1, VOIR[heure >= dernier() ? 0 : heure + 1], true); poser(bouton2, 'Au jardin', false); bouton2.setAttribute('aria-label', 'Sortir au jardin'); bouton2.hidden = !surSortie }
  }
  const suivante = () => { nuit = false; passer(heure >= dernier() ? 0 : heure + 1) }
  bouton1.addEventListener('click', () => { aider(); gestes.fermer(); comparer ? finition(1) : suivante() }); bouton2.addEventListener('click', () => { aider(); gestes.fermer(); comparer ? finition(2) : surSortie?.() })
  addEventListener('keydown', e => {                                      // H change l'heure, F le plein écran
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return
    if (e.key === 'h' || e.key === 'H') suivante(); if (e.key === 'f' || e.key === 'F') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}) }, { signal })
  // au clavier seulement : une liste des pièces, visible quand on y arrive avec la touche Tab
  const auClavier = e => document.documentElement.classList.toggle('int-clavier', e.key === 'Tab'); for (const t of ['keydown', 'pointerdown']) addEventListener(t, auClavier, { signal, capture: true })      // le cadre blanc autour de l'image : seulement quand on y arrive avec la touche Tab, ni en la touchant, ni en marchant
  const pieces = Object.assign(document.createElement('nav'), { className: 'int-pieces', ariaLabel: 'Aller dans une pièce' }); calque.prepend(pieces)
  for (const p of R.plan.pieces) { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: p.nom }); b.addEventListener('click', () => { gestes.aller(p.sonde[0], p.sonde[2]); reveiller() }); pieces.append(b) }

  // ---- taille : la toile, le champ de vision et les marges des étiquettes
  let aTailler = true
  function tailler() {
    aTailler = false; const w = toile.clientWidth, h = toile.clientHeight; if (!w || !h) return
    R.redim(); marche.cadrer(w, h); const c = toile.getBoundingClientRect(), s = getComputedStyle(calque), m = c => 12 + (parseFloat(s[c]) || 0)
    gestes.cadrer(w, h, { left: c.left, top: c.top }, { h: m('paddingTop'), d: m('paddingRight'), g: m('paddingLeft'), b: Math.max(m('paddingBottom'), c.bottom - $('.int-actions').getBoundingClientRect().top + 12) })
  }
  const mesure = new ResizeObserver(() => { aTailler = true }); mesure.observe(toile)

  // ---- à chaque image. On ne redessine que si quelque chose bouge : le téléphone reste froid.
  let boucle = 0, avant = performance.now(), encore = true, veille = 0, guide = null      // guide : la page mène la caméra (arrivée en vol depuis le jardin)
  const reveiller = () => { veille = 0; encore = true }
  function avancer(dt) {                                                  // un pas de temps sans dessiner ; vrai si l'image a changé
    horloge += dt; for (const p of prevu.filter(p => p.t <= horloge)) p.f(); prevu = prevu.filter(p => p.t > horloge)
    if (guide) { guide(dt); return true }
    approcher(marche.moi); const m = marche.maj(dt), g = gestes.maj(dt, m); return m || g || prevu.length > 0
  }
  function image(t) {
    boucle = requestAnimationFrame(image); const dt = Math.min(.25, Math.max(.001, (t - avant) / 1000)); avant = t
    if (aTailler) { tailler(); reveiller() }
    if (avancer(dt)) reveiller()
    if (!encore) return
    if (R.rendre(dt) === undefined) encore = (veille += dt) < 3           // rendu.js ne redessine que s'il y a du nouveau (une carte de lumière qui arrive, par exemple) ; s'il ne le dit pas, on s'arrête trois secondes après le dernier mouvement
  }
  toile.addEventListener('pointerdown', reveiller, { signal })
  toile.addEventListener('webglcontextlost', e => {                       // le téléphone a repris la mémoire : on le dit, et on propose de reprendre
    e.preventDefault(); cancelAnimationFrame(boucle); calque.classList.add('arret'); aide.textContent = 'La visite s’est mise en pause'; const b = bouton1.cloneNode(); b.textContent = 'Reprendre'; b.addEventListener('click', () => location.reload()); $('.int-actions').replaceChildren(b) }, { signal })

  tailler(); boutons(); gestes.niveau(niveau); gestes.maj(0, true); if (heure) { passer(Math.min(heure, dernier()), .001); avancer(.02); await Promise.race([R.suite, new Promise(ok => setTimeout(ok, 9000))]); R.tout?.() }      // arrivée de soir ou de nuit : lampes et ciel d'abord
  R.rendre(0); await new Promise(ok => requestAnimationFrame(ok)); avant = performance.now(); boucle = requestAnimationFrame(image)
  if (comparer) Promise.resolve(R.suite).then(() => signal.aborted || R.preparer?.(3 - niveau))      // l'autre finition se prépare en silence : la bascule est immédiate
  return {
    R, marche, gestes, calque, avancer, finition, passer, reveiller, guider(f) { guide = f; reveiller() }, bienvenue: () => aider('debut'), get heure() { return heure }, get niveau() { return niveau },
    fermer() { fin.abort(); cancelAnimationFrame(boucle); clearTimeout(aider.t); mesure.disconnect(); calque.remove(); toile.classList.remove('int-toile'); document.documentElement.classList.remove('int-clavier'); toile.style.cursor = ''; R.fermer() },
  }
}
