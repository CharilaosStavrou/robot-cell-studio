import type { RobotId } from './models.ts'

/** A value read from an official document, or null when it could not be verified. */
export interface Spec {
  value: number
  unit: string
  source: string
}

export interface CatalogEntry {
  id: RobotId
  name: string
  maker: string
  blurb: string
  specs: { payload: Spec | null; reach: Spec | null; weight: Spec | null }
  /** Plain-word names, in joint order. */
  joints: string[]
  license: { name: string; text: string; holders: string; origin: string; originUrl: string; changes: string }
}

// Read on 24 December 2026.
/** Technical specification, updated December 2026. Weight includes the cable. */
const UR_SHEET =
  'https://www.universal-robots.com/manuals/EN/DataSheets/UR5e_techsheet_pdf_online/UR5e_techsheet_en.pdf'
/** Mobile robotics brochure, page 8: table "LBR iiwa 14 R820". */
const KUKA_BROCHURE =
  'https://www.kuka.com/-/media/kuka-corporate/countries/nordic/documents/amr---autonomous-mobile-robotics.pdf?rev=b6ea2923797c4df2b6c6c1a4d031f65c'
/** Product page, "General attributes": Robot Payload, Robot Reach, Mechanical weight. */
const FANUC_PAGE = 'https://www.fanuc.eu/eu-en/product/robot/crx-5ia'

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
    joints: ['Base', 'Shoulder', 'Elbow', 'Wrist 1', 'Wrist 2', 'Wrist 3'],
    license: {
      name: 'BSD 3-Clause',
      text: '/licenses/ur5e.txt',
      holders: '© 2018 ROS Industrial Consortium',
      origin: 'MuJoCo Menagerie, from ROS-Industrial ur_e_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/universal_robots_ur5e',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added.',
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
    joints: ['Base', 'Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Wrist', 'Flange'],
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
    joints: ['Base', 'Shoulder', 'Elbow', 'Forearm', 'Wrist', 'Flange'],
    license: {
      name: 'Apache 2.0',
      text: '/licenses/crx5ia.txt',
      holders: '© 2025-2026 FANUC CORPORATION and FANUC America Corporation',
      origin: 'MuJoCo Menagerie, from FANUC fanuc_description',
      originUrl: 'https://github.com/google-deepmind/mujoco_menagerie/tree/main/fanuc_crx5ia',
      changes: 'Converted to GLB, simplified within 0.15 mm, surface finish added, company lettering trimmed flush.',
    },
  },
}
