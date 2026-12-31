const MENAGERIE = {
  repo: 'https://github.com/google-deepmind/mujoco_menagerie',
  commit: '0b8773ab17a2472e819ac366cd9f73d4df352435',
}
const UR_FINISH = {
  linkgray: { roughness: 0.36, metalness: 0.4 },
  jointgray: { roughness: 0.42, metalness: 0.05 },
  urblue: { roughness: 0.38, metalness: 0 },
  black: { roughness: 0.6, metalness: 0 },
}

/**
 * Colours always come from the source model. `finish` only adds how the surface
 * reflects light (roughness, metalness), which MJCF does not describe. `lettering`
 * lists brand letters set into a part. They are trimmed flush with it and take its colour.
 * `inlay` lists letters that are already flush: they only take the colour of the part.
 * `engraved` says how many flat faces of a mesh carry an engraved logo, which is filled.
 * `drop` removes loose pieces inside a box: letters stuck onto a part.
 * `press` moves the faces of raised letters from one level to another, onto the surface.
 *
 * `hide` leaves out whole meshes that are only lettering.
 *
 * `kind` is an arm (default), a gripper, a mobile robot or a humanoid. A humanoid has:
 * `detail`: how far triangles may move in the `first` and `second` pass, in metres. Between the two,
 *   everything is left out that can be seen from fewer than `least` of 160 sides of its own link.
 *   `finer` gives single links a smaller second step.
 * `soles` and `palms`: the link, the side that rests on the floor or on a box, and what points
 *   forward or along the fingers. The exact plane is measured on the mesh.
 * `hold`: finger angles in degrees while it holds a box. The palm plane is measured with them.
 */
export const robots = [
  {
    id: 'ur5e',
    ...MENAGERIE,
    file: 'mujoco_menagerie/universal_robots_ur5e/ur5e.xml',
    tool: 'attachment_site',
    engraved: { shoulder_0: 1, upperarm_3: 2, forearm_0: 1, wrist1_1: 1, wrist2_1: 1 },
    ready: [-180, -80, 115, -125, -90, 0],
    finish: UR_FINISH,
  },
  {
    id: 'ur10e',
    ...MENAGERIE,
    file: 'mujoco_menagerie/universal_robots_ur10e/ur10e.xml',
    tool: 'attachment_site',
    engraved: { shoulder_0: 1, upperarm_2: 2, forearm_0: 1, wrist1_1: 1, wrist2_1: 1 },
    ready: [-180, -75, 115, -130, -90, 0],
    finish: UR_FINISH,
  },
  {
    id: 'iiwa14',
    ...MENAGERIE,
    file: 'mujoco_menagerie/kuka_iiwa_14/iiwa14.xml',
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
    file: 'mujoco_menagerie/fanuc_crx5ia/crx5ia.xml',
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
  {
    id: 'panda',
    ...MENAGERIE,
    file: 'mujoco_menagerie/franka_emika_panda/panda_nohand.xml',
    tool: 'attachment_site',
    // "FRANKA EMIKA" on the forearm, the emblem on the hand guide and on the button.
    inlay: { link5_0: ['link5_1'], link6_9: ['link6_1'], link6_10: ['link6_11'] },
    ready: [0, -20, 0, -130, 0, 110, 45],
    finish: {
      white: { roughness: 0.34, metalness: 0 },
      off_white: { roughness: 0.36, metalness: 0 },
      dark_grey: { roughness: 0.5, metalness: 0 },
      green: { roughness: 0.5, metalness: 0 },
      light_blue: { roughness: 0.5, metalness: 0 },
    },
  },
  {
    id: 'irb1200',
    repo: 'https://github.com/ros-industrial/abb',
    commit: '45f4769d826cf3ac62a65495f2db67b78b0c81df',
    file: 'abb/abb_irb1200_support/urdf/irb1200_5_90.xacro',
    tool: 'tool0',
    // The names are those in the DAE files, the values those in abb_resources/urdf/common_colours.xacro.
    colors: {
      colour_abb_white: [0.9254902, 0.9254902, 0.9058824, 1],
      colour_abb_red_logo: [0.8, 0, 0, 1],
      colour_abb_black: [0.1882353, 0.1960784, 0.2039216, 1],
    },
    inlay: { 'link_4/colour_abb_white': ['link_4/colour_abb_red_logo'] },
    // Letters on the back of the upper arm, stuck on as loose pieces.
    drop: { 'link_3/colour_abb_white': [[-0.09, -0.03, 0.028], [-0.06, 0.035, 0.057]] },
    // The logo stands 8 mm proud on both sides of the forearm. Its faces go down to the surface.
    press: { 'link_4/colour_abb_white': { axis: 1, levels: [[-0.057, -0.049], [0.059, 0.051]] } },
    ready: [0, 5, 20, 0, 65, 0],
    finish: {
      colour_abb_white: { roughness: 0.42, metalness: 0 },
      colour_abb_black: { roughness: 0.45, metalness: 0.4 },
    },
  },
  {
    id: 'gripper2f85',
    kind: 'gripper',
    ...MENAGERIE,
    file: 'mujoco_menagerie/robotiq_2f85/2f85.xml',
    tool: 'pinch',
    // In a parallel grip the linkage is a parallelogram: every joint follows the driver.
    follow: { driver: 1, spring_link: 1, follower: -1, coupler: 0 },
    finish: {
      black: { roughness: 0.42, metalness: 0.25 },
      gray: { roughness: 0.32, metalness: 0.7 },
      default: { roughness: 0.36, metalness: 0.6 },
    },
  },
  {
    id: 'apollo',
    kind: 'humanoid',
    ...MENAGERIE,
    file: 'mujoco_menagerie/apptronik_apollo/apptronik_apollo.xml',
    key: 'stand',
    detail: { first: 0.0004, second: 0.001, least: 2, finer: { neck_pitch_link: 0.0003, torso_link: 0.0008, l_wrist_pitch_link: 0.0006, r_wrist_pitch_link: 0.0006 } },
    // The foot frame of the source is tilted against the sole.
    soles: [
      { link: 'l_foot_link', toward: [0.25, -0.17, -0.95], ahead: [0.9628, -0.0434, 0.2667] },
      { link: 'r_foot_link', toward: [0.25, 0.17, -0.95], ahead: [0.9628, 0.0434, 0.2667] },
    ],
    palms: [
      { link: 'l_wrist_pitch_link', toward: [0, -1, 0.14], ahead: [0, 0, -1] },
      { link: 'r_wrist_pitch_link', toward: [0, 1, 0.14], ahead: [0, 0, -1] },
    ],
    finish: {
      visual_light: { roughness: 0.42, metalness: 0.05 },
      visual_dark: { roughness: 0.5, metalness: 0.25 },
    },
  },
  {
    id: 'g1',
    kind: 'humanoid',
    ...MENAGERIE,
    file: 'mujoco_menagerie/unitree_g1/g1_with_hands.xml',
    key: 'stand',
    detail: { first: 0.0001, second: 0.0001, least: 1 },
    // "UNITREE" on the chest and on the back is a mesh of its own.
    hide: ['logo_link'],
    soles: [
      { link: 'left_ankle_roll_link', toward: [0, 0, -1], ahead: [1, 0, 0] },
      { link: 'right_ankle_roll_link', toward: [0, 0, -1], ahead: [1, 0, 0] },
    ],
    palms: [
      { link: 'left_wrist_yaw_link', toward: [0, -1, 0], ahead: [1, 0, 0] },
      { link: 'right_wrist_yaw_link', toward: [0, 1, 0], ahead: [1, 0, 0] },
    ],
    hold: {
      left_hand_thumb_1_joint: 60, left_hand_thumb_2_joint: 25, left_hand_index_0_joint: -30, left_hand_middle_0_joint: -30,
      right_hand_thumb_1_joint: -60, right_hand_thumb_2_joint: -25, right_hand_index_0_joint: 30, right_hand_middle_0_joint: 30,
    },
    finish: {
      metal: { roughness: 0.4, metalness: 0.35 },
      black: { roughness: 0.5, metalness: 0.1 },
    },
  },
  {
    id: 'mir250',
    kind: 'mobile',
    repo: 'https://github.com/DFKI-NI/mir_robot',
    commit: '0f32785392019e19dc8919e573f63ab3c85b5c0c',
    file: 'mir_robot/mir_description/urdf/mir.urdf.xacro',
    args: { mir_type: 'mir_250' },
    finish: {
      dark_grey: { roughness: 0.42, metalness: 0.15 },
      black: { roughness: 0.55, metalness: 0 },
    },
  },
]
