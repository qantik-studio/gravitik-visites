// Calculs du lecteur, séparés pour être essayés sans navigateur (essais_v3b/lecteur/calculs.mjs).
const R = Math.PI / 180

// Champ vertical en degrés pour un écran de proportions a (largeur / hauteur) : au plus 70° en largeur (objectif normal,
// jamais fisheye), et en hauteur fov si l'écran est couché, 75° s'il est debout. Les images d'attente couvrent exactement
// 70 x 55° et 70 x 75° : recadrées par « object-fit: cover », elles ont toujours la focale de la caméra.
export const champ = (a, fov) => Math.min(a > 1 ? fov : 75, 2 * Math.atan(Math.tan(35 * R) / a) / R)

// Netteté : l'entraînement élargit chaque point de 0,3 px² à sa focale f0, sans toucher à son opacité. On garde cette part
// à la focale de l'écran, qui dépend de la hauteur h de l'image en pixels. Le terme suit k, pas k² (audit du 22/12/2026).
export const flou = (h, fov, f0) => .3 * h / 2 / Math.tan(fov * R / 2) / f0

// Hauteur minimale en degrés selon la distance à la cible : h0 en deçà de d0, h1 au-delà de d1, passage doux entre les deux.
export function hauteurMin(d, [[d0, h0], [d1, h1]]) {
  const t = Math.min(1, Math.max(0, (d - d0) / (d1 - d0)))
  return h0 + (h1 - h0) * t * t * (3 - 2 * t)
}

// Résolution adaptative, par paliers de 0,25 pixel par point entre 1 et max (2 au plus). On descend quand l'appareil peine,
// on remonte après quatre secondes fluides en mouvement. Un palier deux fois trop lourd n'est plus repris : pas de va-et-vient.
// vides : durées des dernières images où rien n'était dessiné, donc le rythme propre de l'écran. Un téléphone en économie
// d'énergie est bridé à 30 images par seconde, calculs ou non : baisser la résolution n'y changerait rien.
// Jusqu'à CONFORT, on vise le rythme de l'écran, 120 images par seconde sur un iPhone Pro : en mouvement, l'œil suit la fluidité avant la
// finesse, et l'image est refaite à pleine résolution dès l'arrêt (splat.js). Plus bas, on ne descend que sous 48 images par seconde.
const CONFORT = 1.5
// depart, plafond : palier d'ouverture, et palier le plus fin permis en mouvement.
export function resolution(max, depart = max, plafond = max) {
  const echecs = {}, vides = []
  let dpr = depart, lent = 0, presque = 0, fluide = 0
  return {
    max, get dpr() { return dpr },
    image(dt, dessinee) {   // dt : durée de l'image précédente (ms), dessinée ou non. Rend vrai si le palier change.
      if (!dessinee) { vides.push(dt); if (vides.length > 15) vides.shift(); return false }
      const repos = [...vides].sort((a, b) => a - b)[vides.length >> 1] ?? 16.7
      const grave = dt > Math.max(21, 1.3 * repos), trop = dt > Math.max(10.9, 1.3 * repos), plus = Math.min(plafond, dpr + .25)
      lent = Math.max(0, lent + (grave ? 2 : -1)); presque = Math.max(0, presque + (trop ? 2 : -1)); fluide = trop ? 0 : fluide + 1
      if ((lent > 40 && dpr > 1) || (presque > 40 && dpr > CONFORT)) { echecs[dpr] = (echecs[dpr] ?? 0) + 1; dpr = Math.max(1, dpr - .25) }
      else if (fluide > 240 && dpr < plafond && !(echecs[plus] > 1)) dpr = plus
      else return false
      lent = presque = fluide = 0; return true
    },
  }
}
