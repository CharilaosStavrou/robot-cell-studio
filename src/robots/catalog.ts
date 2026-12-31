import type { Vec3 } from '../kinematics/math.ts'
import { models } from './models.ts'
import type { Hand, ModelId, RobotId } from './models.ts'

/** A value read from an official document, or null when it could not be verified. */
export interface Spec {
  value: number
  unit: string
  source: string
}

export interface PartEntry {
  name: string
  /** Used where there is little room. */
  short?: string
  maker: string
  license: { name: string; text: string; holders: string; origin: string; originUrl: string; changes: string }
}
export interface CatalogEntry extends PartEntry {
  id: RobotId
  blurb: string
  specs: { payload: Spec | null; reach: Spec | null; weight: Spec | null }
  /** Highest speed of each joint in degrees per second, in joint order. */
  speeds: { value: number[]; source: string }
  /** Shown under the figures when the source needs a word of explanation. */
  specNote?: string
  /** Plain-word names, in joint order. */
  joints: string[]
  /** What each joint moves, in joint order. Used in collision warnings. */
  parts: string[]
  /** A remark on one joint, shown next to its slider. */
  jointNotes?: Record<number, string>
}

// Read on 24 December 2026.
/** Technical specification, updated December 2026. Weight includes the cable. */
const UR_SHEET =
  'https://www.universal-robots.com/manuals/EN/DataSheets/UR5e_techsheet_pdf_online/UR5e_techsheet_en.pdf'
/** Technical specification, updated December 2026. Weight includes the cable. */
const UR10_SHEET =
  'https://www.universal-robots.com/manuals/EN/DataSheets/UR10e_techsheet_pdf_online/UR10e_techsheet_en.pdf'
/** Mobile robotics brochure, page 8: table "LBR iiwa 14 R820". */
const KUKA_BROCHURE =
  'https://www.kuka.com/-/media/kuka-corporate/countries/nordic/documents/amr---autonomous-mobile-robotics.pdf?rev=b6ea2923797c4df2b6c6c1a4d031f65c'
/** Product page of the LBR iiwa 14 R820, article 246833, table "Speed with rated payload". */
const KUKA_PAGE = 'https://my.kuka.com/s/product/lbr-iiwa-14-r820/01t58000002hnktAAA?language=en_US'
/** Product page, "General attributes": Robot Payload, Robot Reach, Mechanical weight. */
const FANUC_PAGE = 'https://www.fanuc.eu/eu-en/product/robot/crx-5ia'

/** "Panda Technical Data", May 2018, by Franka Emika. The copy is hosted by a reseller. */
const PANDA_SHEET = 'https://www.generationrobots.com/media/panda-franka-emika-datasheet.pdf'
/** IRB 1200 data sheet, variant IRB 1200-5/0.9. */
const ABB_SHEET = 'https://library.e.abb.com/public/a2343909f52f463794af0380c8525df7/IRB1200%20datasheet_220308.pdf'
/** 2F-85 and 2F-140 instruction manual, pages 78 and 80. */
const ROBOTIQ_MANUAL = 'https://blog.robotiq.com/hubfs/support-files/2F-85_2F-140_General_PDF_20210623.pdf'
const MIR_PAGE = 'https://mobile-industrial-robots.com/products/robots/mir250/specifications'

const UR_PARTS = ['shoulder', 'upper arm', 'forearm', 'first wrist part', 'second wrist part', 'flange']
const UR_ELBOW: Record<number, string> = {
  2: 'The datasheet allows ±360°. This app stops at ±180°, as the source model and the ROS driver from Universal Robots do: beyond that the elbow runs into the shoulder.',
}

export const catalog: Record<RobotId, CatalogEntry> = {
  ur5e: {
    id: 'ur5e',
    name: 'UR5e',
    maker: 'Universal Robots',
    blurb: 'Six joints. The last three together form the wrist.',
    specs: {
      payload: { value: 5, unit: 'kg', source: UR_SHEET },
      reach: { value: 850, unit: 'mm', source: UR_SHEET },
      weight: { value: 20.7, unit: 'kg', source: UR_SHEET },
    },
    speeds: { value: [180, 180, 180, 180, 180, 180], source: UR_SHEET },
    joints: ['Base', 'Shoulder', 'Elbow', 'Wrist 1', 'Wrist 2', 'Wrist 3'],
    parts: UR_PARTS,
    jointNotes: UR_ELBOW,
    license: {
      name: 'BSD 3-Clause',
      text: '/licenses/ur5e.txt',
      holders: '© 2018 ROS Industrial Consortium',
      origin: 'MuJoCo Menagerie, from ROS-Industrial ur_e_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/universal_robots_ur5e',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added, engraved logo on the joint caps filled.',
    },
  },
  ur10e: {
    id: 'ur10e',
    name: 'UR10e',
    maker: 'Universal Robots',
    blurb: 'The larger version of the UR5e, for heavier parts and wider cells.',
    specs: {
      payload: { value: 12.5, unit: 'kg', source: UR10_SHEET },
      reach: { value: 1300, unit: 'mm', source: UR10_SHEET },
      weight: { value: 33.3, unit: 'kg', source: UR10_SHEET },
    },
    speeds: { value: [120, 120, 180, 180, 180, 180], source: UR10_SHEET },
    joints: ['Base', 'Shoulder', 'Elbow', 'Wrist 1', 'Wrist 2', 'Wrist 3'],
    parts: UR_PARTS,
    jointNotes: UR_ELBOW,
    license: {
      name: 'BSD 3-Clause',
      text: '/licenses/ur10e.txt',
      holders: '© 2018 ROS Industrial Consortium',
      origin: 'MuJoCo Menagerie, from ROS-Industrial ur_e_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/universal_robots_ur10e',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added, engraved logo on the joint caps filled.',
    },
  },
  iiwa14: {
    id: 'iiwa14',
    name: 'LBR iiwa 14',
    maker: 'KUKA',
    blurb: 'Seven joints, so the elbow can move while the tool stays still.',
    specs: {
      payload: { value: 14, unit: 'kg', source: KUKA_BROCHURE },
      reach: { value: 820, unit: 'mm', source: KUKA_BROCHURE },
      weight: { value: 29.9, unit: 'kg', source: KUKA_BROCHURE },
    },
    speeds: { value: [85, 85, 100, 75, 130, 135, 135], source: KUKA_PAGE },
    joints: ['Base', 'Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Wrist', 'Flange'],
    parts: ['shoulder', 'lower upper arm', 'upper arm', 'elbow', 'forearm', 'wrist', 'flange'],
    license: {
      name: 'BSD 3-Clause and BSD 2-Clause',
      text: '/licenses/iiwa14.txt',
      holders: '© 2012-2022 Robot Locomotion Group @ CSAIL; © 2016 Salvatore Virga, Marco Esposito; © 2015 Robert Krug, Todor Stoyanov',
      origin: 'MuJoCo Menagerie, from Drake and iiwa_stack',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/kuka_iiwa_14',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added, logo lettering trimmed flush.',
    },
  },
  crx5ia: {
    id: 'crx5ia',
    name: 'CRX-5iA',
    maker: 'FANUC',
    blurb: 'A slim arm whose wrist sits to one side of the forearm.',
    specs: {
      payload: { value: 5, unit: 'kg', source: FANUC_PAGE },
      reach: { value: 994, unit: 'mm', source: FANUC_PAGE },
      weight: { value: 25, unit: 'kg', source: FANUC_PAGE },
    },
    speeds: { value: [150, 150, 180, 225, 225, 225], source: FANUC_PAGE },
    joints: ['Base', 'Shoulder', 'Elbow', 'Forearm', 'Wrist', 'Flange'],
    parts: ['shoulder', 'upper arm', 'elbow', 'forearm', 'wrist', 'flange'],
    license: {
      name: 'Apache 2.0',
      text: '/licenses/crx5ia.txt',
      holders: '© 2025-2026 FANUC CORPORATION and FANUC America Corporation',
      origin: 'MuJoCo Menagerie, from FANUC fanuc_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/fanuc_crx5ia',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added, company lettering trimmed flush.',
    },
  },
  panda: {
    id: 'panda',
    name: 'Panda',
    maker: 'Franka Emika',
    blurb: 'A light research arm with seven joints.',
    specs: {
      payload: { value: 3, unit: 'kg', source: PANDA_SHEET },
      reach: { value: 855, unit: 'mm', source: PANDA_SHEET },
      weight: { value: 18, unit: 'kg', source: PANDA_SHEET },
    },
    speeds: { value: [150, 150, 150, 150, 180, 180, 180], source: PANDA_SHEET },
    specNote: "Franka's own 2018 data sheet, in a reseller's copy. It gives the weight as about 18 kg.",
    joints: ['Base', 'Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Wrist', 'Flange'],
    parts: ['shoulder', 'lower upper arm', 'upper arm', 'elbow', 'forearm', 'wrist', 'flange'],
    license: {
      name: 'Apache 2.0',
      text: '/licenses/panda.txt',
      holders: 'The license file names no holder. The model derives from franka_description by Franka Emika.',
      origin: 'MuJoCo Menagerie, from franka_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/franka_emika_panda',
      changes:
        'Converted to GLB without the original hand, simplified within 0.15 mm, surface finish added, company lettering and emblems coloured like the part around them.',
    },
  },
  irb1200: {
    id: 'irb1200',
    name: 'IRB 1200-5/0.9',
    short: 'IRB 1200',
    maker: 'ABB',
    blurb: 'A classic industrial arm for work behind a fence.',
    specs: {
      payload: { value: 5, unit: 'kg', source: ABB_SHEET },
      reach: { value: 901, unit: 'mm', source: ABB_SHEET },
      weight: { value: 54, unit: 'kg', source: ABB_SHEET },
    },
    speeds: { value: [288, 240, 300, 400, 405, 600], source: ABB_SHEET },
    joints: ['Base', 'Shoulder', 'Elbow', 'Forearm', 'Wrist', 'Flange'],
    parts: ['shoulder', 'upper arm', 'elbow', 'forearm', 'wrist', 'flange'],
    jointNotes: {
      5: 'The data sheet gives ±400° as the factory setting. This app stops at ±360°, as the source model does.',
    },
    license: {
      name: 'Apache 2.0',
      text: '/licenses/irb1200.txt',
      holders: 'Package by Geoffrey Chiou and Levi Armstrong, Southwest Research Institute, for ROS-Industrial',
      origin: 'ros-industrial/abb, abb_irb1200_support',
      originUrl: 'https://github.com/ros-industrial/abb/tree/noetic-devel/abb_irb1200_support',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added, raised logos on the arm removed.',
    },
  },
}

/** Models that are not arms. */
export const extras: Record<Exclude<ModelId, RobotId>, PartEntry> = {
  gripper2f85: {
    name: '2F-85 gripper',
    maker: 'Robotiq',
    license: {
      name: 'BSD 2-Clause',
      text: '/licenses/gripper2f85.txt',
      holders: '© 2013 ROS-Industrial',
      origin: 'MuJoCo Menagerie, from ROS-Industrial robotiq_2f_85_gripper_visualization',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/robotiq_2f85',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added.',
    },
  },
  mir250: {
    name: 'MiR250',
    maker: 'Mobile Industrial Robots',
    license: {
      name: 'BSD 3-Clause',
      text: '/licenses/mir250.txt',
      holders: '© 2018-2026 Martin Günther (DFKI GmbH) and contributors',
      origin: 'DFKI-NI/mir_robot, mir_description',
      originUrl: 'https://github.com/DFKI-NI/mir_robot/tree/noetic/mir_description',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added.',
    },
  },
}
/** Stroke, payload for a friction grip, and weight with the coupling. */
export const gripperSpecs: Record<'stroke' | 'payload' | 'weight', Spec> = {
  stroke: { value: 85, unit: 'mm', source: ROBOTIQ_MANUAL },
  payload: { value: 5, unit: 'kg', source: ROBOTIQ_MANUAL },
  weight: { value: 0.925, unit: 'kg', source: ROBOTIQ_MANUAL },
}
/** Data sheet of the VG10, read by Charilaos Stavrou. The gripper in this app is a generic one with these numbers. */
const VG10_SHEET = 'https://onrobot.com/storage/datasheets/vg10.pdf'
export const vacuumSpecs: Record<'weight' | 'payload' | 'grip' | 'release', Spec> & { size: { value: Vec3; unit: string; source: string } } = {
  weight: { value: 1.62, unit: 'kg', source: VG10_SHEET },
  /** Rated load. Whether suction holds the real carton is not calculated. */
  payload: { value: 10, unit: 'kg', source: VG10_SHEET },
  /** Time to grip, and to let go. */
  grip: { value: 0.35, unit: 's', source: VG10_SHEET },
  release: { value: 0.2, unit: 's', source: VG10_SHEET },
  size: { value: [390, 390, 105], unit: 'mm', source: VG10_SHEET },
}
/** Said wherever the vacuum gripper is. */
export const SUCTION = 'Whether suction holds the real carton is not calculated.'
/** Kilograms on the flange before the arm has taken anything. */
export const handWeight = (hand?: Hand) => (hand ? vacuumSpecs : gripperSpecs).weight.value
/** Every value is from the specification page of MiR. */
export type MirSpec =
  | 'payload' | 'weight' | 'height' | 'speed' | 'corridor' | 'corridorMuted'
  | 'runFull' | 'runEmpty' | 'standby' | 'charging' | 'dockAt' | 'dockTurn' | 'stopX' | 'stopAt' | 'stopTurn'
export const mirSpecs: Record<MirSpec, Spec> = {
  height: { value: 300, unit: 'mm', source: MIR_PAGE },
  payload: { value: 250, unit: 'kg', source: MIR_PAGE },
  weight: { value: 94, unit: 'kg', source: MIR_PAGE },
  speed: { value: 2, unit: 'm/s', source: MIR_PAGE },
  /** Corridor width in the default setup, with the protective fields of the scanners on. */
  corridor: { value: 1450, unit: 'mm', source: MIR_PAGE },
  /** Only with the footprint setting at its smallest and the protective fields muted. */
  corridorMuted: { value: 850, unit: 'mm', source: MIR_PAGE },
  /** "Active operation time" with maximum payload and with none, and "standby time". All are given as "up to". */
  runFull: { value: 13, unit: 'h', source: MIR_PAGE },
  runEmpty: { value: 17.5, unit: 'h', source: MIR_PAGE },
  standby: { value: 22, unit: 'h', source: MIR_PAGE },
  /** Minutes of driving with maximum payload for one minute of charging, "up to". */
  charging: { value: 16, unit: 'min', source: MIR_PAGE },
  /** Accuracy in controlled conditions: docked to a VL-marker (the same along and across), and moved to a position. */
  dockAt: { value: 3, unit: 'mm', source: MIR_PAGE },
  dockTurn: { value: 0.5, unit: '°', source: MIR_PAGE },
  stopX: { value: 60, unit: 'mm', source: MIR_PAGE },
  stopAt: { value: 85, unit: 'mm', source: MIR_PAGE },
  stopTurn: { value: 4, unit: '°', source: MIR_PAGE },
}

/** What a link is called, the gripper included. */
export function linkName(robot: RobotId, link: number): string {
  const { links } = models[robot]
  if (link >= links.length) return 'gripper'
  for (let i = link; i >= 0; i = links[i].parent) {
    const { joint } = links[i]
    if (joint !== null) return catalog[robot].parts[joint]
  }
  return 'base'
}
