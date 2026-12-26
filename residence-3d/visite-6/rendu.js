// Le rendu de l'appartement : lumière cuite additionnée, table de couleurs, reflets, exposition, résolution qui s'adapte.
// Deux finitions sur place : 1 « Commercialisation » (dessin direct, reflets par sondes, miroirs exacts) ; 2 « Signature » (nappe du sol, vitres exactes, halo, affinage à l'arrêt, cartes pleine taille).
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { Passe, enBandes, image, monter, vers } from './passe.js'
import { COULEURS, chargerTable } from './couleurs.js'
import { Lumiere, Ombres, naturel } from './lumiere.js'
import { LISSE, Matieres, maxDehors } from './matieres.js'
import { Nappe, Plans, Sondes } from './reflets.js'
import { Chaine, Lissage } from './image.js'

// expositions reprises après l'arrivée de la table de couleurs commune au jardin et à l'appartement (elles remplacent celles du plan)
const CHAUDE = [1, .7, .42], borne = (x, a, b) => Math.min(b, Math.max(a, x)), douce = (x, a, b) => { x = borne((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x) }, souffle = async () => { await new Promise(ok => setTimeout(ok)); await globalThis.__repos?.() }
const lire = async u => { const r = await fetch(u); if (!r.ok) throw Error(`fichier absent : ${u}`); return r }

class Rendu {
  constructor({ toile, base, niveau, telephone = false, surProgres = () => {}, vol = false }) {      // vol : la page mène la caméra depuis le jardin, l'image peut être transparente (voir percer)
    Object.assign(this, { toile, base, telephone, surProgres, vol }); if (this.base && !this.base.endsWith('/')) this.base += '/'
    this.n = this.niveauVoulu = niveau === 1 ? 1 : 2; this.z = 0; this.zDit = false; this.ev = 0; this.echelle = 1; this.cran = 0; this.sale = true; this.affine = 0; this.images = 0; this.occupe = true; this.perdu = this.fini = false
    this.parts = [0, 0, 0, 0]; this.vueAvant = new THREE.Matrix4(); this.projAvant = new THREE.Matrix4(); this.p = new THREE.Vector3(); this.cl = new THREE.Color(); this.blanc = new THREE.Vector3(1, 1, 1); this.blancBut = new THREE.Vector3(1, 1, 1); this.temps = { moyen: 16, n: 0, calme: 0, essais: 0, lent: 0, avant: 0, repos: 0 }; this.chrono = { appels: 0, triangles: 0 }
  }

  // ---------------------------------------------------------------- chargement
  async ouvrir() {
    const { base, toile, telephone } = this, plan = this.plan = await (await lire(base + 'plan.json')).json()
    const rendu = this.renderer = new THREE.WebGLRenderer({ canvas: toile, antialias: this.n === 1, alpha: !!this.vol, stencil: false, powerPreference: 'high-performance' }); this.lisseSeul = rendu.getContext().getContextAttributes().antialias
    rendu.outputColorSpace = THREE.LinearSRGBColorSpace; rendu.toneMapping = THREE.NoToneMapping; rendu.autoClear = false; rendu.info.autoReset = false; rendu.setPixelRatio(1); rendu.sortObjects = true; this.passe = new Passe(rendu)
    toile.addEventListener('webglcontextlost', this.surPerte = e => { e.preventDefault(); this.perdu = true }); toile.addEventListener('webglcontextrestored', this.surRetour = () => location.reload())
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.camera = new THREE.PerspectiveCamera(62, 1.6, .05, 90); this.camera.isPrincipale = true; this.camera.position.fromArray(plan.depart.pos); this.camera.lookAt(...plan.depart.regard)
    const petit = telephone || this.n === 1, jour = plan.lumieres.filter(l => l.genre === 'jour').map(l => l.id), autres = plan.lumieres.filter(l => l.genre !== 'jour').map(l => l.id), nCartes = plan.lumieres.filter(l => l.genre === 'jour').reduce((n, l) => n + Object.keys(l.cartes ?? {}).length, 0)
    const part = { glb: 0, cartes: 0, table: 0, dehors: 0 }, avance = () => this.surProgres(.92 * (part.glb * .6 + part.cartes * .25 + part.table * .05 + part.dehors * .1))
    this.ombres = new Ombres({ rendu, passe: this.passe, plan }); const lumiere = this.lumiere = new Lumiere({ rendu, passe: this.passe, plan, base, petit, lieu: this.ombres.lieu })
    const [octets, table] = await Promise.all([this.telecharger(base + this.modele(petit), f => { part.glb = f; avance() }), chargerTable(base + plan.lut.fichier, plan.lut).then(t => { part.table = 1; avance(); return t }),
      lumiere.charger(jour, () => { part.cartes += 1 / Math.max(1, nCartes); avance() }), this.chargerDehors('jour').then(() => { part.dehors = 1; avance() }), this.chargerRelief()])
    this.table = table; const racine = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(octets, '')).scene; this.scene.add(racine)
    const m = this.matieres = new Matieres({ plan, table: COULEURS(plan.lut), tableCouleurs: table, lumiere, ombres: this.ombres, hdr: false }), objets = m.convertir(racine, Math.min(rendu.capabilities.getMaxAnisotropy(), petit ? 4 : 8)); this.scene.add(m.dome()); if (this.relief) this.scene.add(m.relief(this.relief)); this.poserDehors()
    this.noeuds = new Map(); racine.traverse(o => { if (o.name && !this.noeuds.has(o.name)) this.noeuds.set(o.name, o) }); this.scene.updateMatrixWorld(true)
    this.jeu = { petit, lumiere, images: m.images, cours: Promise.resolve() }; this.jeux = { [petit ? 'petit' : 'grand']: this.jeu }; if (!lumiere.liste.length) this.secours()
    lumiere.poserSols(this.scene, objets); await lumiere.deplier(this.scene, objets); this.baies = this.ouvertures(objets); lumiere.fenetres(this.baies); await this.ombres.charger(base, n => this.noeud(n)); m.brancher(); this.rugosites(objets); await this.monterImages(m.images)
    this.sondes = new Sondes({ rendu, passe: this.passe, plan, taille: petit ? 128 : 256, finesse: petit ? 32 : 48 }); this.sondes.brancher(m.u); lumiere.heure(0); lumiere.figer(); lumiere.sommer(); m.lampes(); this.ciel()
    const outils = this.outils(this.n); await this.compiler(this.n, outils); if (this.fini) return this; this.monter(outils); this.redim(); this.exposer(0, true)
    for (let i = 0; i < 12 * this.sondes.pieces.length; i++) { this.sondes.avancer(1, this.z, this.photo); if (i % 6 === 5) await souffle() } this.sondes.neuves = true; this.occupe = false; this.sale = true; this.rendre(0); this.surProgres(1)
    this.suite = this.chargerSuite(autres).catch(e => console.warn(e)); return this
  }
  modele(petit) { return petit ? 'c02_leger.glb' : 'c02.glb' }
  async telecharger(url, sur) {
    const r = await lire(url), t = +r.headers.get('content-length') || 6e6; if (!r.body) return r.arrayBuffer(); const l = r.body.getReader(), m = []; let n = 0; for (;;) { const { done, value } = await l.read(); if (done) break; m.push(value); n += value.length; sur(Math.min(1, n / t)) }
    const o = new Uint8Array(n); let k = 0; for (const x of m) { o.set(x, k); k += x.length } sur(1); return o.buffer
  }
  async monterImages(images) {      // tout est monté sur la carte graphique avant la première image, sans figer la page ; puis la mémoire du processeur est rendue
    const l = new Set([...images.values()].flat().filter(Boolean)); let o = 0; for (const t of l) { if (this.fini) return; o += t.image.width * t.image.height * 4 * 4 / 3; await enBandes(this.renderer, t) } for (const t of l) t.image.close?.(); images.octets = o
  }
  async chargerDehors(quand) {      // panorama entier, ou seulement sa bande utile (plan.dehors.bande) ; petit fichier sur téléphone ; sa clarté à l'horizon sert aux vitres
    const D = this.dehors ??= {}, f = this.plan.dehors?.[quand], leger = this.telephone || this.n === 1; let im; try { im = await image(this.base + (leger ? f.replace(/([^/]+)$/, 'petit/$1') : f)) } catch { try { im = await image(this.base + f) } catch { this.degrade(quand); return } }
    const v = Math.abs(im.width / im.height - 2) < .02 ? [0, 1] : this.plan.dehors.bande ?? [0, 1], c = Object.assign(document.createElement('canvas'), { width: 128, height: 64 }).getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 64 * v[0], 128, 64 * (v[1] - v[0]))
    const d = c.getImageData(0, 16, 128, 24).data, s = [0, 0, 0], q = maxDehors(this.plan, quand); for (let i = 0; i < d.length; i++) if (i % 4 < 3) s[i % 4] += (d[i] / 255) ** 2.2 * q / 3072
    const l = Math.min(im.width, this.renderer.capabilities.maxTextureSize, leger ? 4096 : 8192); if (l < im.width) try { const p = await createImageBitmap(im, { resizeWidth: l, resizeHeight: Math.round(im.height * l / im.width), resizeQuality: 'high', colorSpaceConversion: 'none' }); im.close?.(); im = p } catch { /* navigateur qui ne sait pas réduire : on garde la grande */ }
    D.octets = (D.octets ?? 0) + im.width * im.height * 16 / 3; D[quand] = await monter(this.renderer, im, { wrapS: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); D[quand + 'Clair'] = s; D[quand + 'Bande'] = v; this.poserDehors()
  }
  // le relief du dehors : le panorama découpé en pavés, chacun à sa vraie distance (essai/relief_fin.py). Un fichier fin pour l'œil, un léger pour les reflets et le téléphone.
  async chargerRelief() {
    const F = this.plan.dehors?.relief; if (!F) return; const forme = async nom => {
      const b = await (await lire(this.base + F.fichier.replace(/[^/]+$/, nom))).blob(), gz = new Uint8Array(await b.slice(0, 1).arrayBuffer())[0] === 0x1f, q = new Uint8Array(await new Response(gz ? b.stream().pipeThrough(new DecompressionStream('gzip')) : b).arrayBuffer())      // certains serveurs l'ouvrent déjà
      const [n, large] = new Uint32Array(q.buffer, 0, 2), lieu = new Uint16Array(n * 4), loin = new Uint16Array(n * 4), v = (c, i) => q[8 + 2 * c * n + i] | q[8 + (2 * c + 1) * n + i] << 8; let x = 0, y = 0, r = 0
      for (let i = 0, k = 0; i < n; i++, k += 4) { const g = v(2, i); lieu[k] = x = x + v(0, i) & 65535; lieu[k + 1] = y = y + v(1, i) & 65535; lieu[k + 2] = g & 255; lieu[k + 3] = g >> 8; loin[k] = r = r + v(3, i) & 65535; loin[k + 1] = r + v(4, i) & 65535; loin[k + 2] = r + v(5, i) & 65535; loin[k + 3] = loin[k + 2] + v(6, i) & 65535 }
      const g = new THREE.InstancedBufferGeometry(), d = new THREE.InstancedBufferAttribute(loin, 4); d.isFloat16BufferAttribute = true; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 2, 1, 1, 2, 3]); g.setAttribute('lieu', new THREE.InstancedBufferAttribute(lieu, 4)); g.setAttribute('loin', d); g.instanceCount = n; g.large = large; return g
    }
    try { const leger = forme('petit/relief_pave.gz'), [pleine, legere] = await Promise.all([this.telephone ? leger : forme('relief_pave.gz'), leger]); this.relief = { pleine, legere } } catch (e) { console.warn('relief du dehors absent', e) }      // sans lui, le panorama reste à l'infini
  }
  poserDehors() { const u = this.matieres?.u, D = this.dehors; if (u) ['jour', 'nuit'].forEach((q, i) => { u[q].value = D?.[q] ?? this.matieres.noir; const v = D?.[q + 'Bande'] ?? [0, 1]; u.bande.value.setComponent(i * 2, v[0]).setComponent(i * 2 + 1, v[1]) }) }
  degrade(quand) {      // pas encore de panorama : un simple dégradé de ciel et de jardin
    const n = 64, d = new Uint8Array(n * 4), m = maxDehors(this.plan, quand), c = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), T = quand === 'jour' ? [[1.1, 1.15, 1.2], [.35, .55, .95], [.30, .36, .22], [.14, .17, .08]] : [[.010, .013, .021], [.003, .005, .012], [.0022, .0026, .0030], [.0012, .0014, .0016]]
    for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + .5) / n, q = y > 0 ? c(T[0], T[1], Math.min(1, y * 1.6)) : c(T[2], T[3], Math.min(1, -y * 3)); d.set([...q.map(x => 255 * Math.min(1, x / m) ** (1 / 2.2)), 255], i * 4) }
    const t = this.dehors[quand] = new THREE.DataTexture(d, 1, n); Object.assign(t, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true }); if (quand === 'jour') this.dehors.jourClair = [.8, .85, .8]; this.poserDehors()
  }
  async chargerSuite(ids) {      // lampes, lune et dehors de nuit arrivent sans bruit pendant que l'on regarde déjà
    const L = this.lumiere; for (const id of ids) { if (this.fini) return; await L.charger([id]); await souffle() }
    if (!this.dehors?.nuit) await this.chargerDehors('nuit'); if (L.h > .5) this.sale = true
  }
  // pas encore de cartes cuites : un éclairage tout simple, pour que l'appartement se voie quand même
  secours() { const l = this.lumiere, g = this.renderer; for (const id of [...new Set(this.matieres.objets.map(o => o.atlas).filter(a => a >= 0))]) { const a = l.creer(id, 256); g.setRenderTarget(a.lum); g.setClearColor(new THREE.Color(.16, .155, .15), 1); g.clear() } g.setRenderTarget(null); g.setClearColor(0, 0); l.sommer = () => 0; this.sansCartes = true }
  ouvertures(objets) { const P = this.plan.pieces, b = new THREE.Vector3(); return objets.filter(o => o.grande).map(o => { o.boite.getCenter(b); let q = 0, d = 1e9; P.slice(0, 3).forEach((p, i) => { const e = Math.hypot(...[b.x, b.y, b.z].map((x, k) => Math.max(p.boite[0][k] - x, x - p.boite[1][k], 0))); if (e < d) { d = e; q = i } }); return { boite: o.boite, piece: q } }) }
  rugosites(objets) {      // rugosité moyenne et vraie hauteur de chaque sol : elles règlent le flou de la nappe et le contact des reflets
    this.rug = [.33, .33, .33, .6]; this.haut = [0, 0, 0, 0].fill(this.plan.sol_y ?? 6.115); const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true })
    for (const o of objets) { if (!o.sol || !o.uni || /palette/.test(o.source.name)) continue; let g = 1; const im = o.source.roughnessMap?.image; if (im) { c.drawImage(im, 0, 0, 8, 8); const d = c.getImageData(0, 0, 8, 8).data; g = 0; for (let i = 0; i < 64; i++) g += d[i * 4 + 1] / 255 / 64 } const z = this.pieceDe(o.boite.getCenter(this.p)); this.rug[z] = borne(g * o.source.roughness, .08, .9); this.haut[z] = o.boite.max.y }
    this.haut[3] = this.haut[0]
  }

  // ---------------------------------------------------------------- finition, tailles, préparation
  outils(n) {      // ce que demande une finition, gardé pour y revenir sans attendre ; la mémoire de la carte graphique n'est prise que pour celle qui est montrée
    const G = this.trousses ??= {}; if (G[n]) return G[n]; const { renderer: rendu, passe, matieres: m } = this, o = G[n] = { chaine: null, nappe: null, lissage: null }
    if (n === 2) { o.chaine = new Chaine({ rendu, passe, table: COULEURS(this.plan.lut), tableCouleurs: this.table, ech: 4, percee: m.u.percee }); o.nappe = new Nappe({ rendu, passe, u: m.u, ech: this.telephone ? 0 : 4 }); o.nappe.m.uniforms.rug.value.set(this.rug.map(r => r * LISSE)) } else if (!this.lisseSeul) o.lissage = new Lissage({ rendu, passe }); return o
  }
  monter(outils) {
    const { renderer: rendu, matieres: m, n } = this; m.sortie(n === 2); this.plans?.fermer(); [this.chaine, this.nappe, this.lissage].forEach(x => x?.liberer()); m.u.solPlan.value = 0; m.u.vernis.value = n === 2 ? 1 : 0; m.u.tSol.value = m.noir; Object.assign(this, outils)
    this.plans = new Plans({ rendu, u: m.u, objets: m.objets, nombre: n === 2 && !this.telephone ? 2 : 1, hdr: n === 2 })
  }
  redim() {
    const t = this.toile, l = t.clientWidth || 1280, h = t.clientHeight || 800, tel = this.telephone, un = this.n === 1, r = Math.min(devicePixelRatio || 1, tel && !un ? 1.75 : 2, Math.sqrt((tel ? 1.6e6 : 3.7e6) / (l * h))), k = un ? this.echelle : 1, L = Math.max(16, Math.round(l * r * k)), H = Math.max(16, Math.round(h * r * k)); if (L !== t.width || H !== t.height) this.renderer.setSize(L, H, false); this.L = L; this.H = H
    this.camera.aspect = l / h; this.camera.updateProjectionMatrix(); const bas = this.cran > 0, p = tel || bas ? .6 : .75; this.plans.taille(L * p, H * p); if (!un) { this.chaine.taille(L, H); const q = bas ? .33 : tel ? .4 : .5; this.nappe.taille(L * q, H * q) } else this.lissage?.taille(L, H); this.sale = true; this.affine = 0
  }
  async compiler(n, outils) {      // programmes compilés sans figer la page, pendant que l'autre finition reste à l'écran
    const { renderer: g, matieres: m, scene, camera } = this, avant = m.hdr, attentes = [], passes = new THREE.Group(); camera.updateMatrixWorld(); g.setRenderTarget(null); m.sortie(n === 2)
    for (const v of ['legere', 'pleine']) { m.passer(v); attentes.push(g.compileAsync(scene, camera)) } m.sortie(avant); m.passer('pleine')
    for (const o of [this.sondes, outils.chaine, outils.nappe, outils.lissage]) for (const k of ['m', 'mR', 'mA', 'mF', 'mC']) if (o?.[k]) passes.add(new THREE.Mesh(this.passe.forme, o[k])); attentes.push(g.compileAsync(passes, camera)); await Promise.all(attentes)
  }
  async niveau(n) {      // change de finition sur place, d'une image à l'autre
    n = n === 1 ? 1 : 2; if (n === this.niveauVoulu) return this.bascule; this.niveauVoulu = n
    return this.bascule = (async () => {
      const outils = this.outils(n); await this.compiler(n, outils); if (n !== this.niveauVoulu || this.fini) return
      if (n !== this.n) { this.n = n; this.cran = 0; this.echelle = 1; this.monter(outils); this.redim(); this.exposer(0, true); this.rendre(0) } await this.prendre(this.telephone || n === 1 ? 'petit' : 'grand')
    })()
  }
  async preparer(n) { await this.suite; await this.compiler(n, this.outils(n)); if (!this.fini && !this.telephone) await this.charger(n === 1 ? 'petit' : 'grand') }      // facultatif, pour comparer : l'autre finition se charge en silence, la bascule est ensuite immédiate
  async charger(nom) {      // jeu de fichiers : « petit » (léger) ou « grand » (pleine taille)
    const J = this.jeux[nom] ??= { petit: nom === 'petit' }, m = this.matieres; if (this.sansCartes) return this.jeu
    await (J.cours ??= (async () => {
      const L = J.lumiere = new Lumiere({ rendu: this.renderer, passe: this.passe, plan: this.plan, base: this.base, petit: J.petit, lieu: this.ombres.lieu }), ids = [...this.lumiere.sources].sort((a, b) => (b.eclat.r > 0) - (a.eclat.r > 0)).map(s => s.id)
      if (!J.images) [J.images] = await Promise.all([lire(this.base + this.modele(J.petit)).then(r => r.arrayBuffer()).then(b => m.lireImages(b)), L.charger(ids)]); if (this.fini) return; await this.monterImages(J.images); L.poserSols(this.scene, m.objets); await L.deplier(this.scene, m.objets, f => this.auPoint(f), this.jeu.lumiere); L.fenetres(this.baies)
    })()); return J
  }
  async prendre(nom) {      // une fois chargés, on passe d'un jeu à l'autre sans attendre
    const J = await this.charger(nom), m = this.matieres; if (this.fini || nom !== (this.telephone || this.niveauVoulu === 1 ? 'petit' : 'grand') || J === this.jeu) return
    J.lumiere.suivre(this.lumiere); this.jeu = J; this.lumiere = m.lumiere = J.lumiere; J.lumiere.sommer(); m.brancher(); m.habiller(J.images); this.sondes.salir(); this.sale = true
  }
  auPoint(f) { const v = this.matieres.objets.map(o => o.maille.visible); for (const o of this.matieres.objets) o.maille.visible = true; f(); this.matieres.objets.forEach((o, i) => { o.maille.visible = v[i] }) }
  // tout mettre à jour d'un coup, sans fondu (captures, retour d'une longue pause)
  tout() { const S = this.sondes; this.camera.updateMatrixWorld(); if (!this.zDit) this.z = this.pieceDe(this.camera.position); this.lumiere.figer(); for (let i = 0; i < 6 && this.lumiere.sommer(); i++); this.matieres.lampes(); this.ciel(); this.exposer(0, true); S.z = -1; S.reste.fill(1); S.avancer(12 * S.pieces.length, this.z, this.photo); this.sale = true }

  // ---------------------------------------------------------------- réglages demandés par le lecteur
  noeud(nom) { return this.noeuds.get(nom) ?? null }
  lampe(id, r) { this.lumiere.lampe(id, r); const s = this.lumiere.source(id); if (s && !s.charge) this.lumiere.charger([id]).then(() => { this.sale = true }) }
  etatLampe(id) { return this.lumiere.source(id)?.etat ?? { allumee: false, intensite: 0, teinte: 'chaude' } }
  heure(h, secondes = 0) { this.lumiere.heure(h, secondes); if (h > .5) { this.lumiere.charger(['lune']); if (!this.dehors?.nuit && !this.nuitVue) { this.nuitVue = true; this.chargerDehors('nuit').then(() => { this.sale = true }) } } }
  couleur(nom, rgb) { for (const c of this.matieres.couleurs.get(nom) ?? []) c.uni.base.value.setRGB(c.base.r * rgb[0] / Math.max(c.ref[0], 1e-3), c.base.g * rgb[1] / Math.max(c.ref[1], 1e-3), c.base.b * rgb[2] / Math.max(c.ref[2], 1e-3)); this.sondes.salir(); this.sale = true }
  bouge(noeud) { noeud?.updateWorldMatrix(false, true); noeud?.traverse(o => { for (const r of this.plans?.liste ?? []) if (r.o.maille === o) { this.plans.situer(r); r.o.boite.setFromObject(o) } }); this.ombres.placer(); this.sondes.salir(); this.sale = true }
  piece(id) { const i = this.plan.pieces.findIndex(p => p.id === id); if (i >= 0) { this.z = i; this.zDit = true } this.sale = true }
  ecart(i, p) { const [a, c] = this.plan.pieces[i].boite; return Math.hypot(Math.max(a[0] - p.x, p.x - c[0], 0), Math.max(a[1] - p.y, p.y - c[1], 0), Math.max(a[2] - p.z, p.z - c[2], 0)) }
  pieceDe(p) { let q = 0, d = 1e9; for (let i = 0; i < this.plan.pieces.length; i++) { const e = this.ecart(i, p); if (e < d - 1e-6) { d = e; q = i } } return q }
  auNord(p) { return p.z < this.plan.pieces[0].boite[0][2] - .05 }      // chambre et salle de bains : derrière le mur du séjour
  // part de chaque pièce là où est la caméra : tout glisse en passant une porte (1,2 m de chaque côté), et la même place donne toujours la même image
  peser() {
    const w = this.parts, n = Math.min(4, this.plan.pieces.length); let min = 1e9, s = 0; for (let i = 0; i < n; i++) min = Math.min(min, w[i] = this.ecart(i, this.camera.position)); for (let i = 0; i < n; i++) s += w[i] = 1 - douce(w[i] - min, 0, 1.2); for (let i = 0; i < n; i++) w[i] /= s
  }

  // exposition de la pièce et de l'heure ; au niveau 2 l'œil s'habitue en plus à la lumière qu'il y a vraiment
  evVoulu() { let s = 0; for (let i = 0; i < 4; i++) if (this.parts[i] > 0) s += this.parts[i] * this.evDe(i); return s }
  evDe(z) {
    const p = this.plan.pieces[z], e = p.expo, h = this.lumiere.h, ev = h < 1 ? e.jour + (e.soir - e.jour) * h : e.soir + (e.nuit - e.soir) * (h - 1), dehors = p.id === 'terrasse', sombre = p.id === 'bains'; if (this.sansCartes) return ev
    if (this.n === 1) return dehors ? ev : ev - .15 * douce(h, .3, 1) - .1 * douce(h, 1, 2)      // toutes les lampes de la pièce sont à fond : un peu moins de pose, pour garder la profondeur
    const L = this.lumiere, c = this.cl, lampes = sombre ? 1 : .8 * borne((h - .4) / .6, 0, 1); let ref = 0      // la salle de bains est réglée lampe allumée, même le jour
    for (const s of L.sources) { const m = s.moyenne[z]; if (s.lampe) { const t = s.teinte ?? CHAUDE; ref += (.2126 * t[0] + .7152 * t[1] + .0722 * t[2]) * (s.force ?? 1) * m * lampes } else { naturel(s.id, h, c); ref += (.2126 * c.r + .7152 * c.g + .0722 * c.b) * (s.force ?? 1) * m } }
    return ref > 1e-6 ? ev + (sombre ? 0 : .5) * douce(h, 1.2, 2) + borne((sombre ? .9 - .2 * douce(h, 1, 2) : dehors ? .5 : .5 + .22 * douce(h, .4, 1)) * Math.log2(ref / Math.max(L.clarte(z), ref * .004)), -.15 - .45 * douce(h, .3, 1.3), 1.9) : ev
  }
  blancVoulu() {      // comme l'œil et l'appareil photo : le soir, la couleur des lampes est en partie corrigée, et le dehors devient plus bleu
    const L = this.lumiere, P = this.parts, w = this.blancBut.set(1, 1, 1), soir = .58 * douce(L.h, .4, 1.5); let r = 0, v = 0, b = 0, lampes = 0, eau = 0; for (let i = 0; i < 4; i++) if (this.plan.pieces[i]?.id === 'bains') eau = P[i]; for (const s of L.sources) { let m = 0; for (let i = 0; i < 4; i++) m += P[i] * s.moyenne[i]; r += s.eclat.r * m; v += s.eclat.g * m; b += s.eclat.b * m; if (s.lampe) lampes += (.2126 * s.eclat.r + .7152 * s.eclat.g + .0722 * s.eclat.b) * m } const l = .2126 * r + .7152 * v + .0722 * b; if (l < 1e-7) return w
    const k = soir + (.8 - soir) * borne(lampes / l, 0, 1) * eau; if (k < 1e-3) return w      // la salle de bains, éclairée par ses lampes même en plein jour, est corrigée aussi
    w.set(borne((l / Math.max(r, 1e-9)) ** k, .6, 1), (l / Math.max(v, 1e-9)) ** k, borne((l / Math.max(b, 1e-9)) ** k, 1, 2)); return w.multiplyScalar(l / (.2126 * r * w.x + .7152 * v * w.y + .0722 * b * w.z))
  }
  exposer(dt, net = false) {
    this.peser(); const b = this.evVoulu(), a = this.ev, w = this.blancVoulu(), q = this.blanc; this.ev = net ? b : vers(a, b, dt, .9); if (net) q.copy(w); else { q.x = vers(q.x, w.x, dt, .9); q.y = vers(q.y, w.y, dt, .9); q.z = vers(q.z, w.z, dt, .9) }
    this.matieres.u.expo.value.copy(q).multiplyScalar(2 ** this.ev); return Math.abs(this.ev - b) > .003 || Math.abs(q.x - w.x) + Math.abs(q.z - w.z) > .004
  }
  ciel() { const u = this.matieres.u, h = this.lumiere.h, d = this.dehors?.jourClair ?? [1, 1, 1]; naturel('dehorsJour', h, u.partJour.value); naturel('dehorsNuit', h, u.partNuit.value); u.dehorsClair.value.copy(u.partJour.value); u.dehorsClair.value.r *= d[0]; u.dehorsClair.value.g *= d[1]; u.dehorsClair.value.b *= d[2]; u.soleil.value.w = 1; u.vitre.value = .3 + .35 * douce(h, 0, .8) + .35 * douce(h, 1, 1.6); u.soir.value = Math.max(0, 1 - Math.abs(h - 1) / .8) }

  // ---------------------------------------------------------------- une image
  photo = (cam, z) => {      // ce que voit une sonde
    const m = this.matieres, u = m.u, f = u.filtre.value, k = u.nord.value; u.nord.value = +this.auNord(cam.position); u.filtre.value = this.plan.pieces[z].id === 'terrasse' ? 1 : this.plan.dehors?.filtre ?? .55; m.passer('legere'); this.renderer.clear(); this.renderer.render(this.scene, cam); m.passer('pleine'); u.filtre.value = f; u.nord.value = k
  }
  rendre(dt = 0) {
    if (this.perdu || this.fini) return false; if (this.occupe) return true; const force = dt === 0, reel = dt; dt = Math.min(dt, .1); const { renderer: g, camera, matieres: m, lumiere: L, sondes: S } = this, u = m.u; g.info.reset()
    camera.updateMatrixWorld(); if (!this.zDit) this.z = this.pieceDe(camera.position)
    let anime = L.avancer(dt); const paquets = L.sommer(3); if (anime || paquets) { m.lampes(); this.ciel() } if (paquets) S.salir()      // les sondes ne se refont que si la lumière a vraiment changé
    if (this.exposer(dt)) anime = true; let f = 0; for (let i = 0; i < 4; i++) f += this.parts[i] * (this.plan.pieces[i]?.id === 'terrasse' ? 1 : this.plan.dehors?.filtre ?? .55); f = vers(u.filtre.value, f, force ? 9 : dt, .9); if (f !== u.filtre.value) { u.filtre.value = f; anime = true }
    const vue = !camera.matrixWorld.equals(this.vueAvant) || !camera.projectionMatrix.equals(this.projAvant); this.vueAvant.copy(camera.matrixWorld); this.projAvant.copy(camera.projectionMatrix); u.hSol.value = this.haut[this.z]; u.nord.value = +this.auNord(camera.position)
    const change = anime || paquets || vue || this.sale || S.sales, fin = this.n === 2 && !u.percee.value ? 12 : 0; this.sale = false; this.dt = force ? 1 : dt; if (change) this.affine = 0; else if (!force && this.affine >= fin) return false
    if (this.adapter(reel, vue)) this.sale = true; if (S.sales) S.avancer(vue ? 1 : 2, this.z, this.photo)
    this.n === 2 ? this.signature() : this.simple(); this.chrono.appels = g.info.render.calls; this.chrono.triangles = g.info.render.triangles; this.images++
    return change || this.affine < fin
  }
  ordonner() { const p = this.camera.position; for (const o of this.matieres.objets) if (o.vitre || o.voile) o.maille.renderOrder = 10 - Math.min(8, o.boite.distanceToPoint(p)) }      // vitres et voilages : du plus loin au plus près
  // arrivée en vol depuis le jardin : à 1 le dehors est vide et laisse voir ce qui est sous la toile, à 0 le panorama est là
  percer(q) { const p = this.matieres.u.percee; q = borne(q, 0, 1); if (p.value !== q) { p.value = q; this.sale = true } }
  miroirs(choix) { const P = this.plans, pc = this.matieres.u.percee, q = pc.value; pc.value = 0; for (let i = 0; i < choix.length; i++) { const r = choix[i]; if (!r?.o.miroir) continue; r.o.maille.visible = false; P.dessiner(r, i, this.camera, this.scene); r.o.maille.visible = true } P.montrer(); pc.value = q }      // un miroir garde toujours son dehors
  opaque() { if (!this.vol || this.matieres.u.percee.value) return; const gl = this.renderer.getContext(); gl.colorMask(false, false, false, true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.colorMask(true, true, true, true); gl.clearColor(0, 0, 0, 0) }      // toile transparente, mais dehors en place : plus aucun trou au bord des feuilles
  simple() {
    const g = this.renderer, m = this.matieres; this.ordonner(); m.passer('pleine'); this.miroirs(this.plans.choisir(this.camera, 0, this.dt)); g.setRenderTarget(this.lissage?.ecran ?? null); g.clear(); g.render(this.scene, this.camera); this.lissage?.poser(); this.opaque()
  }
  signature() {
    const { renderer: g, scene, camera, matieres: m, nappe, plans, chaine } = this, u = m.u, k = u.percee.value ? 0 : this.affine, pauvre = this.cran > 1; this.ordonner()
    if (k > 0) { const a = (k * .754877666) % 1 - .5, b = (k * .569840296) % 1 - .5; camera.projectionMatrix.elements[8] += a * 2 / this.L; camera.projectionMatrix.elements[9] += b * 2 / this.H; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert() }      // image décalée d'une fraction de point
    const choix = plans.choisir(camera, pauvre ? 0 : douce(this.lumiere.h, 0, .8), this.dt); let sol = false; if (!pauvre && camera.position.y > u.hSol.value) for (const o of m.objets) if (o.sol && o.uni && plans.frustum.intersectsBox(o.boite)) { sol = true; break } u.solPlan.value = 0; m.passer('legere')
    if (sol) { for (const o of m.objets) if (o.sol) o.maille.visible = false; nappe.dessiner(camera, scene); for (const o of m.objets) if (o.sol) o.maille.visible = !!o.legere }
    for (let i = 0; i < choix.length; i++) if (choix[i]?.o.vitre) plans.dessiner(choix[i], i, camera, scene); m.passer('pleine'); this.miroirs(choix)
    u.solPlan.value = sol ? 1 : 0; g.setRenderTarget(chaine.regler(this.echelle)); g.clear(); g.render(scene, camera); if (k > 0) camera.updateProjectionMatrix()
    if (!pauvre) chaine.halo(); if (k > 0) chaine.cumuler(k); chaine.finir(pauvre ? 0 : .06 + .05 * douce(this.lumiere.h, .4, 1.4), k > 0); this.affine++
  }
  // la qualité suit la machine : d'abord la résolution, puis les reflets. Si baisser n'aide pas (écran bloqué à 30 images par seconde), on revient.
  adapter(dt, vue) {
    const t = this.temps, bas = this.telephone ? .6 : .65; if (!dt || !vue) { t.n = 0; return false } if (dt > .09) { if (++t.lent < 6) return false; t.lent = 0; if (this.echelle === bas && this.cran === 2) return false; this.echelle = bas; this.cran = 2; this.redim(); return true } t.lent = 0; t.moyen += (dt * 1000 - t.moyen) * .06; if (t.repos > 0) t.repos--; if (++t.n < 30) return false
    if (t.avant) { const mieux = t.moyen < t.avant.ms * .93; if (!mieux) { this.echelle = t.avant.echelle; this.cran = t.avant.cran; t.repos = 1800; t.avant = 0; t.n = 0; this.redim(); return true } t.avant = 0 }
    if (t.moyen > 21 && !t.repos && (this.echelle > bas || this.n === 2 && this.cran < 2)) { t.avant = { ms: t.moyen, echelle: this.echelle, cran: this.cran }; if (this.echelle > bas) this.echelle = Math.max(bas, this.echelle * (t.moyen > 30 ? .75 : .87)); else this.cran++; t.n = 0; t.calme = 0; t.essais++; this.redim(); return true }
    if (t.moyen < 17.5 && this.echelle < 1 && !this.cran && ++t.calme > 240 * t.essais) { this.echelle = Math.min(1, this.echelle * 1.1); t.calme = 0; t.n = 0; this.redim(); return true } return false
  }
  mesures() { const o = x => Math.round(x / 1e5) / 10, J = Object.values(this.jeux ?? {}); return { niveau: this.n, toile: [this.L, this.H], echelle: this.echelle, cran: this.cran, images: this.images, appels: this.chrono.appels, triangles: this.chrono.triangles, ms: this.temps.moyen, ev: this.ev, blanc: this.blanc.toArray().map(x => Math.round(x * 100) / 100), rugosite: this.rug, heure: this.lumiere.h, piece: this.plan.pieces[this.z]?.id, jeu: this.jeu.petit ? 'petit' : 'grand', Mo: { dehors: o(this.dehors?.octets ?? 0), lumiere: o(J.reduce((s, j) => s + (j.lumiere?.octets() ?? 0), 0)), sondes: o(this.sondes.octets()), nappe: o(this.nappe?.octets() ?? 0), plans: o(this.plans?.octets() ?? 0), image: o(this.chaine?.octets() ?? 0), textures: o(J.reduce((s, j) => s + (j.images?.octets ?? 0), 0)) } } }
  fermer() { this.fini = true; const t = this.toile; t.removeEventListener('webglcontextlost', this.surPerte); t.removeEventListener('webglcontextrestored', this.surRetour); [...Object.values(this.trousses ?? {}).flatMap(o => Object.values(o)), this.plans, this.sondes, this.ombres, ...Object.values(this.jeux ?? {}).map(j => j.lumiere), this.matieres, this.passe].forEach(x => x?.fermer()); for (const j of Object.values(this.jeux ?? {})) for (const x of [...(j.images?.values() ?? [])].flat()) x?.dispose(); this.scene?.traverse(o => o.geometry?.dispose()); this.table?.dispose(); this.dehors?.jour?.dispose(); this.dehors?.nuit?.dispose(); this.renderer?.dispose(); this.renderer?.forceContextLoss() }
}

export async function creerRendu(options) { return new Rendu(options).ouvrir() }
