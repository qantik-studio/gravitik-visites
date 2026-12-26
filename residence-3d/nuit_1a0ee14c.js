// Jour et nuit du tour : mêmes points, deux jeux de couleurs. les mêmes vues ont été calculées de jour et de nuit ; la forme des points
// vient du jour, la nuit ne leur a appris que d'autres couleurs. Rien ne se dédouble pendant le passage : seule la lumière change.
// scene.json, clé nuit : couleurs (par point : rouge, vert, bleu en racine de c / 2,25, part de lampe, rangés plan par plan, gzip), couleurs_telephone,
//   atlas (collines de nuit), fond (mer et ciel de nuit), ciel, large et proche (sol de nuit)
import { RgbaArray, dyno, readRgbaArray } from '@sparkjsdev/spark'

const doux = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
// Le soir passe par une lumière basse et chaude avant de s'éteindre ; les lampes s'allument pendant ce temps, d'un coup, comme en vrai
export const soir = u => { const b = doux(0, .38, u) * (1 - doux(.55, .95, u)); return [1 + .05 * b, 1 - .13 * b, 1 - .30 * b] }
export const ombre = u => doux(.12, .92, u), lampe = u => doux(.52, .68, u)

async function octets(u) {
  const r = await fetch(u); if (!r.ok) throw Error(u + ' : ' + r.status)
  return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}

export function nuit(N, { THREE, scene, splat, spark, camera, uB, uS, texture, telephone, marque }) {
  let u = 0, but = 0, pret = null, chargee = false
  const tU = new dyno.DynoFloat({ value: 0 }), tO = new dyno.DynoFloat({ value: 0 }), tL = new dyno.DynoFloat({ value: 0 }), tT = new dyno.DynoVec3({ value: new THREE.Vector3(1, 1, 1) })
  const ciel = scene.getObjectByName('ciel').material

  // Chargé au premier appui seulement : la page de jour ne pèse rien de plus
  const charger = () => pret ??= (async () => {
    const [plan, atlas, tc, large, proche, fond] = await Promise.all([octets(telephone && N.couleurs_telephone || N.couleurs), texture(N.atlas, { generateMipmaps: false, minFilter: THREE.LinearFilter }),
      texture(N.ciel, { generateMipmaps: false, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping }), texture(N.large, { anisotropy: 8 }), texture(N.proche, { anisotropy: 8 }), texture(N.fond, { generateMipmaps: false, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping })])
    const n = plan.length / 4, c = new Uint8Array(4 * n); if (n !== splat.numSplats) throw Error(`nuit : ${n} couleurs pour ${splat.numSplats} points`)
    for (let k = 0; k < 4; k++) for (let i = 0, d = k * n; i < n; i++) c[4 * i + k] = plan[d + i]
    uB.tB2.value = atlas; uB.tF2.value = fond; uS.tL2.value = large; uS.tP2.value = proche; ciel.uniforms.t2.value = tc
    const table = new RgbaArray({ array: c, count: n })
    splat.objectModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
      const { index, rgba } = dyno.splitGsplat(gsplat).outputs, noc = readRgbaArray(table.dyno, index)
      const { c: teinte } = new dyno.Dyno({ inTypes: { j: 'vec4', n: 'vec4', o: 'float', l: 'float', t: 'vec3' }, outTypes: { c: 'vec4' },
        statements: ({ inputs: i, outputs: s }) => [`${s.c} = vec4(mix(${i.j}.rgb * ${i.t}, 2.25 * ${i.n}.rgb * ${i.n}.rgb, mix(${i.o}, ${i.l}, ${i.n}.a)), ${i.j}.a);`] }).apply({ j: rgba, n: noc, o: tO, l: tL, t: tT })
      return { gsplat: dyno.combineGsplat({ gsplat, rgba: teinte }) }
    })
    splat.updateGenerator(); chargee = true
  })().catch(e => { pret = null; throw e })

  function poser(x) {
    u = x; const t = soir(u), o = ombre(u); tU.value = u; tO.value = o; tL.value = lampe(u); tT.value.set(...t)
    uB.uMix.value = o; uB.uJ.value.set(...t); ciel.uniforms.f.value = o; ciel.uniforms.j.value.set(...t); ciel.uniforms.etoiles.value = doux(.7, 1, u)
    splat.updateVersion(); if (!spark.sorting) spark.update({ scene, camera }).catch(e => console.warn('nuit', e)); marque()
  }
  // appelé à chaque image ; rend vrai tant que l'heure change
  let suite = false
  function image(dt) {
    if (u === but) { if (suite && !spark.sorting) { suite = false; poser(u) } return suite }
    suite = true; const p = Math.min(dt, 60) / 3600; poser(u < but ? Math.min(but, u + p) : Math.max(but, u - p)); return true
  }
  return { charger, image, fixer(x) { if (!chargee) return false; if (but !== x || u !== x) { but = x; poser(x) } return true }, poser: async x => { await charger(); but = x; poser(x) }, get u() { return u }, get but() { return but }, aller: async v => { await charger(); but = v; marque() } }
}
