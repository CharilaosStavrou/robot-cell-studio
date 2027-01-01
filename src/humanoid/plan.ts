/**
 * What a humanoid does, kept short: footsteps, changes of posture, and what the arms do when.
 * `poseAt` works out the whole body from it for any moment. The same function serves the planner,
 * its checks and the picture, so what is checked is what is seen.
 */
import type { Pose } from '../kinematics/fk.ts'
import { add, quatFromAxisAngle, quatMul, rotate, scale, sub, toRad } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import type { HumanoidModel, Pair } from '../kinematics/model.ts'
import type { Item } from '../cell/items.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyPoses, within } from './body.ts'
import type { BodyPose } from './body.ts'
import { ease, smoothAt, soleAt, weightKnots } from './gait.ts'
import type { Feet, Footstep, Stride } from './gait.ts'
import type { Girth } from './way.ts'
import { TURN_SPEED, WALK_SPEED } from '../robots/humanoidCatalog.ts'
import { armOf, endOf, legOf, solveLimb } from './limb.ts'
import type { Limb } from './limb.ts'

/** What differs from robot to robot in how it moves. Not from a data sheet: chosen so that it looks right. */
export interface Manner {
  /** Height of the pelvis while it walks, and of the common centre of mass above the floor, in metres. */
  hip: number
  weight: number
  /** Metres that the pelvis is higher when it only stands. */
  taller: number
  /** Steps at the usual walking speed. */
  stride: Stride
  /** Room it takes with hanging arms: to each side while it walks, and all around while it turns. */
  girth: Girth
  /** Angles of the left leg with a bent knee, where the search for a leg starts. */
  bent: number[]
  /** Angles of the left arm when it hangs, with the palm to the thigh and the fingers down. The right one mirrors them. */
  hang: number[]
  /**
   * Which joint of an arm swings it, which bends the elbow and which tips the hand ahead. The first
   * two go forward with negative angles. The third goes against them, so that the hand hangs down.
   */
  shoulder: number
  elbow: number
  wrist: number
  /** +1 for the joints of the right arm that turn the same way as the left ones, else -1. */
  mirror: number[]
  mirrorLeg: number[]
}
/** In a turn it keeps its usual rhythm as far as it can: a step takes as long as one ahead, or up to a fifth less. */
const stride = (s: Omit<Stride, 'turn' | 'quick'>): Stride => ({ ...s, turn: toRad(TURN_SPEED) * s.seconds, quick: s.seconds * 0.8 })
export const manners: Record<HumanoidId, Manner> = {
  apollo: {
    hip: 1.075, weight: 0.92, taller: 0.008,
    stride: stride({ half: 0.125, length: 0.42, seconds: 0.6, lift: 0.075 }),
    girth: { side: 0.47, round: 0.52 },
    bent: [0.08, 0.1, -0.48, 1.03, -0.03, -0.58],
    hang: [0.2, 0, 0.1, -0.34, 0.283, 0.132, -0.134],
    shoulder: 2, elbow: 3, wrist: 5,
    mirror: [-1, -1, 1, 1, -1, 1, -1],
    mirrorLeg: [-1, -1, 1, 1, -1, 1],
  },
  g1: {
    hip: 0.755, weight: 0.62, taller: 0.027,
    stride: stride({ half: 0.1185, length: 0.28, seconds: 0.4, lift: 0.055 }),
    girth: { side: 0.31, round: 0.36 },
    bent: [-0.35, 0, 0, 0.7, -0.35, 0],
    hang: [0.1, 0.26, 0, 1.25, -0.024, 0.124, -0.256],
    shoulder: 0, elbow: 3, wrist: 5,
    mirror: [1, -1, -1, 1, -1, 1, -1],
    mirrorLeg: [1, -1, -1, 1, 1, -1],
  },
}
/** Steps for a walking speed in metres per second: slower ones are shorter and take longer. Turning stays the same. */
export function strideFor(id: HumanoidId, speed: number): Stride {
  const { stride } = manners[id]
  const k = Math.sqrt(speed / WALK_SPEED.usual)
  return { ...stride, length: stride.length * k, seconds: stride.seconds / k }
}
export const mirrored = ({ mirror }: Manner, q: readonly number[]) => q.map((v, i) => v * mirror[i])
export const hanging = (m: Manner): Pair<number[]> => [m.hang.slice(), mirrored(m, m.hang)]

/**
 * Posture of the body. In order: metres that the pelvis is ahead of the weight, metres that it is
 * lower than for walking, how far pelvis, waist and head bend forward in radians, and how loose
 * the body is (1 swings its arms, 0 keeps the chest still).
 */
export type Posture = [ahead: number, drop: number, pelvis: number, waist: number, head: number, loose: number]
/** Taller than it walks, with the knees almost straight. */
export const standing = (robot: HumanoidId): Posture => [0, -manners[robot].taller, 0.01, 0.01, 0, 1]
export interface Change {
  start: number
  seconds: number
  by: Posture
}

/** How a box sits between the palms: where each palm is, seen from the middle of the underside of the box. */
export interface Grip {
  palms: Pair<Pose>
}
export type ArmPhase = { start: number; seconds: number } & (
  /** From one set of angles to another. */
  | { kind: 'free'; from: Pair<number[]>; to: Pair<number[]> }
  /**
   * The palms go to a box that stands still, or leave it. `open` is how far apart and how far above
   * they are at the far end, in metres. They come down first and then close.
   */
  | { kind: 'close' | 'open'; box: Pose; open: Opening }
  /** The palms press, or let go, and nothing moves. */
  | { kind: 'press'; box: Pose }
  /**
   * From where the box stands to where it is carried, or back. `rest` and `ride` are the angles of
   * the arms at both ends. In between the arms go from one to the other, so that no joint leaves
   * the range between two good poses, and the box goes along. Close to where it stands it goes
   * straight up or down. With a `lead` below 1 the arms are stretched out before the body bends
   * all the way, so that they get past the thighs.
   */
  | { kind: 'lift' | 'lower'; rest: Pair<number[]>; ride: Pair<number[]>; lead?: number }
  /** The box rides along with the chest. */
  | { kind: 'carry'; angles: Pair<number[]> }
  /** From one way to carry it to another, higher or lower one. Both palms stay where they are on the box. */
  | { kind: 'bring'; from: Pair<number[]>; to: Pair<number[]> }
)

/** Share of a lift in which the body bends or straightens. The rest is the straight way at the box. */
export const BENDS = 0.8
/** Metres that the box is above its place before it goes straight down. */
const HOVER = 0.07
export type Opening = [aside: number, above: number]

export type Stage = 'walk' | 'reach' | 'grip' | 'lift' | 'carry' | 'lower' | 'release' | 'rise' | 'stand' | 'back'
export interface HumanoidPlan {
  robot: HumanoidId
  seconds: number
  stride: Stride
  first: Feet
  steps: Footstep[]
  /** Posture before anything happens. */
  posture: Posture
  changes: Change[]
  arms: ArmPhase[]
  grip: Grip | null
  /** For each moment what it is busy with, for the timeline. */
  stages: { kind: Stage; start: number; seconds: number }[]
  /** What it carries, where it stood and where it goes. Null when it only walks. */
  box: Item | null
  goal: Item | null
}

const SWING = 0.62
const FLEX = 0.32
const LEVEL = 0.5
const TWIST = 0.13
const COUNTER = 0.7
/** The pelvis comes down when the feet are far apart, about 5 cm for Apollo, as with a person. Without it the knees would have to stay more bent. */
const BOB = 0.3
/** Seconds that the eyes are ahead of the body in a turn. */
const GLANCE = 0.7

const limbs = new Map<HumanoidId, { legs: Pair<Limb>; arms: Pair<Limb> }>()
export function limbsOf(id: HumanoidId) {
  let found = limbs.get(id)
  if (!found) {
    const model = humanoids[id]
    found = { legs: [legOf(model, 0), legOf(model, 1)], arms: [armOf(model, 0), armOf(model, 1)] }
    limbs.set(id, found)
  }
  return found
}

export const postureAt = (plan: Pick<HumanoidPlan, 'posture' | 'changes'>, time: number): Posture =>
  plan.changes.reduce((p, c) => {
    const k = ease((time - c.start) / c.seconds)
    return k === 0 ? p : (p.map((v, i) => v + c.by[i] * k) as Posture)
  }, plan.posture)

/** Between two sets of arm angles. */
export const blend = (a: Pair<number[]>, b: Pair<number[]>, share: number) => a.map((from, side) => from.map((q, i) => q + (b[side][i] - q) * share)) as Pair<number[]>
const about = (axis: 0 | 1 | 2, angle: number): Quat => quatFromAxisAngle([0, 1, 2].map((k) => (k === axis ? 1 : 0)) as Vec3, angle)
/** Where the box is while it is put down (or lifted, backwards), for a share `v` of the time, and what the arms stay close to. */
export function boxBetween(id: HumanoidId, chest: Pose, grip: Grip, ride: Pair<number[]>, rest: Pair<number[]>, v: number, lead = 1): { box: Pose; near: Pair<number[]> } {
  const near = blend(ride, rest, ease(v / (BENDS * lead)))
  const { pos, quat } = within(chest, boxInHands(id, grip, near))
  return { box: { pos: [pos[0], pos[1], pos[2] + HOVER * ease(v / 0.5) * (1 - ease((v - 0.5) / 0.5))], quat }, near }
}
/**
 * The place of a box between two palms, seen from the chest. The arms mirror each other, so the box
 * stays in the middle and does not roll. How far ahead it is, how high and how much it leans come
 * from the average of both hands.
 */
export function boxInHands(id: HumanoidId, grip: Grip, angles: Pair<number[]>): Pose {
  const model = humanoids[id]
  const { arms } = limbsOf(id)
  let [x, z, sin, cos] = [0, 0, 0, 0]
  arms.forEach((arm, side) => {
    const palm = endOf(model, arm, angles[side])
    const ahead = rotate(palm.quat, [1, 0, 0])
    x += palm.pos[0] / 2
    z += palm.pos[2] / 2
    cos += ahead[0]
    sin -= ahead[2]
  })
  // The same direction and the middle between the palms, seen from the box.
  const middle = scale(add(grip.palms[0].pos, grip.palms[1].pos), 0.5)
  const fingers = rotate(grip.palms[0].quat, [1, 0, 0])
  const facing = Math.atan2(fingers[1], fingers[0])
  const down = Math.atan2(-fingers[2], Math.hypot(fingers[0], fingers[1]))
  const quat = quatMul(about(1, Math.atan2(sin, cos) - down), about(2, -facing))
  return { pos: sub([x, 0, z], rotate(quat, middle)), quat }
}
/** The same for the hands on their way to a box or from it: how far aside and above they are. */
export const openAt = (open: Opening, v: number): Opening => [open[0] * ease(v / 0.7), open[1] * ease((v - 0.25) / 0.75)]

/** The palms of a grip on a box that is at `box`, or some way aside and above. */
export const palmsAt = (grip: Grip, box: Pose, [aside, above]: Opening = [0, 0]): Pair<Pose> =>
  grip.palms.map((p) => {
    const at = within(box, p)
    const [x, y, z] = sub(at.pos, scale(rotate(at.quat, [0, 0, 1]), aside))
    return { pos: [x, y, z + above], quat: at.quat }
  }) as Pair<Pose>

/** The pelvis and the waist and neck angles. They do not depend on the arms. */
export interface Trunk {
  root: Pose
  waist: [yaw: number, roll: number, pitch: number]
  neck: [yaw: number, roll: number, pitch: number]
  /** Metres that the right foot is ahead of the left one, times how loose the body is. */
  swing: number
}
interface Track {
  knots: ReturnType<typeof weightKnots>
  omega: number
}
const tracks = new WeakMap<Footstep[], Track>()
function trackOf(plan: HumanoidPlan): Track {
  let t = tracks.get(plan.steps)
  if (!t) tracks.set(plan.steps, (t = { knots: weightKnots(plan.first, plan.steps), omega: Math.sqrt(9.81 / manners[plan.robot].weight) }))
  return t
}

export function trunkAt(plan: HumanoidPlan, time: number, soles = solesAt(plan, time)): Trunk {
  const manner = manners[plan.robot]
  const { knots, omega } = trackOf(plan)
  const [x, y, a] = smoothAt(knots, omega, time)
  const [ahead, drop, pelvis, waist, head, loose] = postureAt(plan, time)
  const apart = sub(soles[1].pose.pos, soles[0].pose.pos)
  const stride = Math.cos(a) * apart[0] + Math.sin(a) * apart[1]
  const twist = TWIST * stride
  const later = smoothAt(knots, omega, time + GLANCE)[2]
  return {
    root: {
      pos: [x + Math.cos(a) * ahead, y + Math.sin(a) * ahead, manner.hip - drop - BOB * stride * stride],
      quat: quatMul(about(2, a + twist), about(1, pelvis)),
    },
    waist: [-twist * (1 + COUNTER * loose), 0, waist],
    neck: [(later - a) * 0.8, 0, head],
    swing: stride * loose,
  }
}
export const solesAt = (plan: HumanoidPlan, time: number) =>
  ([0, 1] as const).map((foot) => soleAt(plan.first, plan.steps, foot, time, plan.stride.lift))

/** The pose of the chest, which carries both arms. */
export function chestOf(model: HumanoidModel, { root, waist }: Pick<Trunk, 'root' | 'waist'>): Pose {
  let pose = root
  const chain: number[] = []
  for (let i = model.torso; i > 0; i = model.links[i].parent) chain.unshift(i)
  for (const i of chain) {
    const link = model.links[i]
    pose = within(pose, link)
    if (link.joint === null) continue
    const { axis } = model.joints[link.joint]
    const k = axis.findIndex((v) => Math.abs(v) > 0.5)
    pose = { pos: pose.pos, quat: quatMul(pose.quat, quatFromAxisAngle(axis, waist[k === 2 ? 0 : k === 0 ? 1 : 2] * Math.sign(axis[k]))) }
  }
  return pose
}

/** Metres that the elbows stick out past the shoulders to the side, on the side where it is more. */
export function flare(id: HumanoidId, angles: Pair<number[]>): number {
  const model = humanoids[id]
  return Math.max(...limbsOf(id).arms.map((arm, side) => {
    const elbow = arm.links.findIndex((l) => model.links[l].joint === arm.joints[3])
    const at = endOf(model, { ...arm, links: arm.links.slice(0, elbow + 1), end: { link: arm.links[elbow], pos: [0, 0, 0], quat: [0, 0, 0, 1] } }, angles[side])
    return Math.abs(at.pos[1]) - Math.abs(model.links[arm.links[0]].pos[1])
  }))
}

/** Angles for joints that turn about one axis of the body each: yaw, roll, pitch. */
export function spread(model: HumanoidModel, joints: readonly number[], [yaw, roll, pitch]: readonly number[], q: number[]) {
  for (const j of joints) {
    const { axis, min, max } = model.joints[j]
    const k = axis.findIndex((v) => Math.abs(v) > 0.5)
    q[j] = Math.min(max, Math.max(min, [roll, pitch, yaw][k] * Math.sign(axis[k])))
  }
}

/** Where an arm that holds a box likes to be: elbows down and a little out. */
export const HOLD: Record<HumanoidId, number[]> = {
  apollo: [0.25, 0, -0.35, -1.35, 0, 0, 0.2],
  g1: [0.15, 0.12, 0, 0.05, 0, 0, 0],
}
export const holding = (id: HumanoidId): Pair<number[]> => [HOLD[id], mirrored(manners[id], HOLD[id])]

export interface Moment extends BodyPose {
  /** The box in its hands, or null. */
  box: Pose | null
  stands: Pair<boolean>
  /** Largest distance between a palm or sole and where it should be. Zero but for rounding. */
  off: number
}

/** Everything about the body at one moment. */
export function poseAt(plan: HumanoidPlan, time: number): Moment {
  const model = humanoids[plan.robot]
  const manner = manners[plan.robot]
  const { legs, arms } = limbsOf(plan.robot)
  const soles = solesAt(plan, time)
  const trunk = trunkAt(plan, time, soles)
  const q = model.ready.slice()
  spread(model, model.groups.waist, trunk.waist, q)
  spread(model, model.groups.neck, trunk.neck, q)
  let off = 0
  legs.forEach((leg, side) => {
    const near = side ? manner.bent.map((v, i) => v * manner.mirrorLeg[i]) : manner.bent
    const s = solveLimb(model, leg, trunk.root, soles[side].pose, near)
    leg.joints.forEach((j, i) => (q[j] = s.q[i]))
    off = Math.max(off, s.off)
  })

  const phase = plan.arms.findLast((p) => p.start <= time + 1e-12) ?? plan.arms[0]
  const u = (time - phase.start) / phase.seconds
  let box: Pose | null = null
  let palms: Pair<Pose> | null = null
  let angles: Pair<number[]> | null = null
  let near = holding(plan.robot)
  if (phase.kind === 'free') {
    angles = blend(phase.from, phase.to, ease(u))
    // The arm on the side of the leg that is behind goes ahead.
    angles.forEach((a, side) => {
      const forward = (side ? -1 : 1) * trunk.swing
      a[manner.shoulder] -= SWING * forward
      a[manner.elbow] -= FLEX * forward
      a[manner.wrist] += LEVEL * forward
    })
  } else if (phase.kind === 'close' || phase.kind === 'open') {
    const v = phase.kind === 'open' ? u : 1 - u
    palms = palmsAt(plan.grip!, phase.box, openAt(phase.open, v))
  } else if (phase.kind === 'press') {
    palms = palmsAt(plan.grip!, phase.box)
  } else if (phase.kind === 'carry') {
    angles = phase.angles
    box = within(chestOf(model, trunk), boxInHands(plan.robot, plan.grip!, angles))
  } else if (phase.kind === 'bring') {
    near = blend(phase.from, phase.to, ease(u))
    box = within(chestOf(model, trunk), boxInHands(plan.robot, plan.grip!, near))
    palms = palmsAt(plan.grip!, box)
  } else if (phase.kind === 'lift' || phase.kind === 'lower') {
    const now = boxBetween(plan.robot, chestOf(model, trunk), plan.grip!, phase.ride, phase.rest, phase.kind === 'lower' ? u : 1 - u, phase.lead)
    ;({ box, near } = now)
    palms = palmsAt(plan.grip!, box)
  }
  const chest = palms && chestOf(model, trunk)
  arms.forEach((arm, side) => {
    let own = angles?.[side]
    if (palms && chest) {
      const s = solveLimb(model, arm, chest, palms[side], near[side])
      own = s.q
      off = Math.max(off, s.off)
    }
    arm.joints.forEach((j, i) => (q[j] = own![i]))
  })
  fingersAt(model, plan, time, q)
  return { root: trunk.root, q, box, stands: soles.map((s) => s.stands) as Pair<boolean>, off }
}

/** Fingers close around a box while the palms come close, and open again after. */
function fingersAt(model: HumanoidModel, plan: HumanoidPlan, time: number, q: number[]) {
  if (!model.hold) return
  const shut = plan.arms.reduce((sum, p) => {
    if (p.kind !== 'close' && p.kind !== 'open') return sum
    return sum + (p.kind === 'close' ? 1 : -1) * ease((time - p.start) / p.seconds)
  }, 0)
  bendFingers(model, q, shut)
}
/** From open (0) to closed around a box (1). A hand without finger joints stays as it is. */
export function bendFingers(model: HumanoidModel, q: number[], shut: number) {
  const { hold, groups } = model
  if (hold) groups.fingers.forEach((list, side) => list.forEach((j, i) => (q[j] = hold[side][i] * shut + (1 - shut) * open(model, j, hold[side][i]))))
}
/** Open fingers are almost straight, except for the thumb, which stays out of the way. */
const open = (model: HumanoidModel, j: number, held: number) => (model.joints[j].name.includes('thumb') ? held : held * 0.15)

/** All links in the cell at one moment. */
export const linksAt = (plan: HumanoidPlan, moment: Moment): Pose[] => bodyPoses(humanoids[plan.robot], moment)
