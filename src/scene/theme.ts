export const colors = {
  backdrop: '#d9dbdd',
  accent: '#2f62f0',
  path: '#5b7396',
  bad: '#d8301f',
  offer: '#168a55',
  x: '#e0443e',
  y: '#22965f',
  z: '#2f62f0',
}
/** The room around the cell. `floor` tints the drawn concrete. */
export const studios = {
  light: { backdrop: colors.backdrop, floor: '#ffffff', polished: true, sun: 2.6, fill: 0.8, room: 0.72 },
  dark: { backdrop: '#1a1d21', floor: '#565d66', polished: false, sun: 2.3, fill: 0.6, room: 0.42 },
} as const

/** Handles and guides live on their own layer, so the floor does not mirror them. */
export const GUIDE_LAYER = 1
