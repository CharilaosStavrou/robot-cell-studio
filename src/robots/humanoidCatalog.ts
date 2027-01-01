/** What is known about the humanoids. Small, and apart from their models, so that it can be read without loading them. */
import type { PartEntry, Spec } from './catalog.ts'
import type { HumanoidId } from './humanoids.ts'

/** Press release of 23 August 2023: 5 ft 8 in, 160 lb, lifts 55 lb, 4 hours per battery, swappable batteries. The first Apollo, not Apollo 2. */
const APOLLO_PAGE = 'https://apptronik.com/news-collection/apptronik-unveils-apollo'
/** Product page, table of the G1 EDU: 1320 x 450 x 200 mm standing, about 35 kg with battery, arm load about 3 kg, about 2 h, 9000 mAh. */
const G1_PAGE = 'https://www.unitree.com/g1'
/** Page of the Dex3-1 hand: 500 g in a load test with a cylinder of 5 cm. */
export const DEX3_PAGE = 'https://support.unitree.com/home/en/dex3-1_hand/about_dex3-1'

// Read by Charilaos Stavrou on 31 December 2026.
export const humanoidSpecs: Record<HumanoidId, { height: Spec; weight: Spec; payload: Spec; battery: Spec }> = {
  apollo: {
    height: { value: 173, unit: 'cm', source: APOLLO_PAGE },
    weight: { value: 72.6, unit: 'kg', source: APOLLO_PAGE },
    payload: { value: 25, unit: 'kg', source: APOLLO_PAGE },
    battery: { value: 4, unit: 'h', source: APOLLO_PAGE },
  },
  g1: {
    height: { value: 132, unit: 'cm', source: G1_PAGE },
    weight: { value: 35, unit: 'kg', source: G1_PAGE },
    payload: { value: 3, unit: 'kg', source: G1_PAGE },
    battery: { value: 2, unit: 'h', source: G1_PAGE },
  },
}

/** The same page of Unitree: the battery holds 9000 mAh, and the charger gives 54 V and 5 A. Apptronik says nothing about charging. */
export const g1Battery: { holds: Spec; charger: Spec } = {
  holds: { value: 9, unit: 'Ah', source: G1_PAGE },
  charger: { value: 5, unit: 'A', source: G1_PAGE },
}

export interface HumanoidEntry extends PartEntry {
  short: string
  blurb: string
  /** Under the figures: what a figure means, and where it is our own reading. */
  notes: string[]
}
export const humanoidCatalog: Record<HumanoidId, HumanoidEntry> = {
  apollo: {
    name: 'Apollo',
    short: 'Apollo',
    maker: 'Apptronik',
    blurb: 'A humanoid as tall as a person. It holds a box between its palms.',
    notes: [
      'The first Apollo, as shown in August 2023, not Apollo 2. The maker gives 5 ft 8 in, 160 lb, 55 lb and 4 hours per battery. Batteries can be swapped.',
      'The 3D model weighs 80.9 kg. The centre of mass is checked with both weights, and the worse result counts.',
    ],
    license: {
      name: 'Apache 2.0',
      text: '/licenses/apollo.txt',
      holders: 'The license file names no holder. The model describes the Apollo of Apptronik.',
      origin: 'MuJoCo Menagerie, apptronik_apollo',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/apptronik_apollo',
      changes: 'Converted to GLB, simplified within 1.4 mm, parts that cannot be seen from outside left out, surface finish added.',
    },
  },
  g1: {
    name: 'G1 EDU',
    short: 'G1',
    maker: 'Unitree',
    blurb: 'A small humanoid with three fingers on each hand, which close on the box.',
    notes: [
      'The maker gives an arm load of about 3 kg and says that it varies greatly with the posture of the arm. This app takes 3 kg as the limit for a box in both hands and does not double it.',
      'That limit comes from the arm. Unitree tested the Dex3-1 hand with 500 g on a 5 cm cylinder.',
    ],
    license: {
      name: 'BSD 3-Clause',
      text: '/licenses/g1.txt',
      holders: '© 2016-2023 HangZhou YuShu TECHNOLOGY CO.,LTD. ("Unitree Robotics")',
      origin: 'MuJoCo Menagerie, unitree_g1, from unitree_ros g1_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/unitree_g1',
      changes: 'Converted to GLB, simplified within 0.2 mm, parts that cannot be seen from outside left out, surface finish added, company lettering left out.',
    },
  },
}

/**
 * Metres per second. Neither maker gives a walking speed on these pages, so this is an assumption.
 * It can be changed, but only to slower: there is no official maximum to check a faster one against.
 */
export const WALK_SPEED = { usual: 0.7, range: [0.3, 0.7] as const }
/**
 * Degrees per second for a turn on the spot. No maker gives one either. It is the same for both
 * robots and for every walking speed, so that it cannot decide between them unseen.
 */
export const TURN_SPEED = 45
export const HONEST = {
  walk: 'Balance while walking, motors and control are not simulated.',
  grip: 'Grip force and friction are not calculated.',
}

/**
 * Sizes that the hands can hold, in metres: from palm to palm, and the height of the box. Found by
 * trying boxes from table to table with this planner, not from a data sheet.
 */
export const HANDS: Record<HumanoidId, { across: [number, number]; tall: [number, number] }> = {
  apollo: { across: [0.12, 0.7], tall: [0.12, 0.7] },
  g1: { across: [0.06, 0.7], tall: [0.05, 0.6] },
}
/**
 * Lowest place that it takes a box from, in metres. Our limit, found by trying with this planner:
 * from the floor only some sizes work, and only right at an edge. From here on the usual ones do.
 */
export const LOWEST = 0.1
