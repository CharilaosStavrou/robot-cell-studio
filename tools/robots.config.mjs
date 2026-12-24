const MENAGERIE = {
  repo: 'https://github.com/google-deepmind/mujoco_menagerie',
  commit: '0b8773ab17a2472e819ac366cd9f73d4df352435',
}

/**
 * Colours always come from the source model. `finish` only adds how the surface
 * reflects light (roughness, metalness), which MJCF does not describe. `lettering`
 * lists brand letters set into a part. They are trimmed flush with it and take its colour.
 */
export const robots = [
  {
    id: 'ur5e',
    ...MENAGERIE,
    file: 'universal_robots_ur5e/ur5e.xml',
    tool: 'attachment_site',
    ready: [-180, -80, 115, -125, -90, 0],
    finish: {
      linkgray: { roughness: 0.36, metalness: 0.4 },
      jointgray: { roughness: 0.42, metalness: 0.05 },
      urblue: { roughness: 0.38, metalness: 0 },
      black: { roughness: 0.6, metalness: 0 },
    },
  },
  {
    id: 'iiwa14',
    ...MENAGERIE,
    file: 'kuka_iiwa_14/iiwa14.xml',
    tool: 'attachment_site',
    lettering: { band: ['kuka'] },
    ready: [0, 30, 0, -85, 0, 65, 0],
    finish: {
      gray: { roughness: 0.4, metalness: 0.08 },
      light_gray: { roughness: 0.4, metalness: 0.08 },
      orange: { roughness: 0.35, metalness: 0 },
    },
  },
  {
    id: 'crx5ia',
    ...MENAGERIE,
    file: 'fanuc_crx5ia/crx5ia.xml',
    tool: 'attachment_site',
    lettering: { j4_0: ['j4_1', 'j4_2'] },
    ready: [0, 10, -20, 0, -60, 0],
    finish: {
      white: { roughness: 0.4, metalness: 0 },
      green: { roughness: 0.4, metalness: 0 },
      gray: { roughness: 0.32, metalness: 0.7 },
      light_gray: { roughness: 0.32, metalness: 0.6 },
      dark_gray: { roughness: 0.4, metalness: 0.5 },
      charcoal: { roughness: 0.5, metalness: 0.2 },
      black: { roughness: 0.55, metalness: 0 },
    },
  },
]
