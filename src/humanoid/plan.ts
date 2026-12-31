/**
 * What a humanoid does, kept short: footsteps, changes of posture, and what the arms do when.
 * `poseAt` works out the whole body from it for any moment. The same function serves the planner,
 * its checks and the picture, so what is checked is what is seen.
 */
import type { Pose } from '../kinematics/fk.ts'
import { norm, quatFromAxisAngle, quatMul, rotate, rotationError, scale, sub } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import type { HumanoidModel, Pair } from '../kinematics/model.ts'
import type { Item } from '../cell/items.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyPoses, within } from './body.ts'
import type { BodyPose } from './body.ts'
import { ease, smoothAt, soleAt, weightKnots } from './gait.ts'
import type { Feet, Footstep, Stride } from './gait.ts'
import { armOf, legOf, solveLimb } from './limb.ts'
import type { Limb } from './limb.ts'

/** What differs from robot to robot in how it moves. Not from a data sheet: chosen so that it looks right. */
export interface Manner {
  /** Height of the pelvis while it walks, and of the common centre of mass above the floor, in metres. */
  hip: number
  weight: number
  /** Metres that the pelvis is higher when it only stands. */
  taller: number
  stride: Stride
  /** Angles of the left leg with a bent knee, where the search for a leg starts. */
  bent: number[]
  /** Angles of the left arm when it hangs. The right one mirrors them. */
  hang: number[]
  /** Which joint of an arm swings it, and which bends the elbow. Both go forward with negative angles. */
  shoulder: number
  elbow: number
  /** +1 for the joints of the right arm that turn the same way as the left ones, else -1. */
  mirror: number[]
  mirrorLeg: number[]
}
export const manners: Record<HumanoidId, Manner> = {
  apollo: {
    hip: 1.035, weight: 0.92, taller: 0.035,
    stride: { half: 0.125, length: 0.42, seconds: 0.6, turn: 0.42, lift: 0.075 },
    bent: [0.08, 0.1, -0.48, 1.03, -0.03, -0.58],
    hang: [0.16, 0, 0.12, -0.42, 0, 0, 0.1],
    shoulder: 2, elbow: 3,
    mirror: [-1, -1, 1, 1, -1, 1, -1],
    mirrorLeg: [-1, -1, 1, 1, -1, 1],
  },
  g1: {
    hip: 0.73, weight: 0.62, taller: 0.045,
    stride: { half: 0.1185, length: 0.28, seconds: 0.4, turn: 0.36, lift: 0.055 },
    bent: [-0.35, 0, 0, 0.7, -0.35, 0],
    hang: [0.12, 0.2, 0, 1.18, 0, 0, 0],
    shoulder: 0, elbow: 3,
    mirror: [1, -1, -1, 1, -1, 1, -1],
    mirrorLeg: [1, -1, -1, 1, 1, -1],
  },
}
export const mirrored = ({ mirror }: Manner, q: readonly number[]) => q.map((v, i) => v * mirror[i])
export const hanging = (m: Manner): Pair<number[]> => [m.hang.slice(), mirrored(m, m.hang)]

/**
 * Posture of the body. In order: metres that the pelvis is ahead of the weight, metres that it is
 * lower than for walking, how far pelvis, waist and head bend forward in radians, and how loose
 * the body is (1 swings its arms, 0 keeps the chest still).
 */
export type Posture = [ahead: number, drop: number, pelvis: number, waist: number, head: number, loose: number]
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
   * From where the box stands to where it is carried, or back. `rest` and `ride` say how it sits in
   * front of the chest at both ends, so that arms and body work together. Close to where it stands
   * it goes straight up or down.
   */
  | { kind: 'lift' | 'lower'; rest: Pose; ride: Pose }
  /** The box rides along with the chest. */
  | { kind: 'carry'; angles: Pair<number[]>; ride: Pose }
)

/** Share of a lift in which the body bends or straightens. The rest is the straight way at the box. */
export const BENDS = 0.8
/** Metres that the box is above its place before it goes straight down. */
const HOVER = 0.07
export type Opening = [aside: number, above: number]

export type Stage = 'walk' | 'reach' | 'grip' | 'lift' | 'carry' | 'lower' | 'release' | 'rise' | 'stand'
export interface HumanoidPlan {
  robot: HumanoidId
  seconds: number
  first: Feet
  steps: Footstep[]
  /** Posture before anything happens. */
  posture: Posture
  changes: Change[]
  arms: ArmPhase[]
  grip: Grip | null
  /** For each moment what it is busy with, for the timeline. */
  stages: { kind: Stage; start: number; seconds: number; move: number }[]
  /** What it carries, and everything else before and after. */
  box: Item | null
  worlds: Item[][]
}

const SWING = 0.62
const FLEX = 0.45
const TWIST = 0.13
const COUNTER = 0.7
const BOB = 0.07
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

const about = (axis: 0 | 1 | 2, angle: number): Quat => quatFromAxisAngle([0, 1, 2].map((k) => (k === axis ? 1 : 0)) as Vec3, angle)
/** Part of the way from one place to another. */
function toward(a: Pose, b: Pose, share: number): Pose {
  const turn = rotationError(a.quat, b.quat)
  const angle = norm(turn)
  return {
    pos: a.pos.map((v, k) => v + (b.pos[k] - v) * share) as Vec3,
    quat: angle < 1e-9 ? b.quat : quatMul(quatFromAxisAngle(scale(turn, 1 / angle), angle * share), a.quat),
  }
}

/** Where the box is while it is put down (or lifted, backwards), for a share `v` of the time. */
export function boxBetween(chest: Pose, ride: Pose, rest: Pose, v: number): Pose {
  const { pos, quat } = within(chest, toward(ride, rest, ease(v / BENDS)))
  return { pos: [pos[0], pos[1], pos[2] + HOVER * ease(v / 0.5) * (1 - ease((v - 0.5) / 0.5))], quat }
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
  ([0, 1] as const).map((foot) => soleAt(plan.first, plan.steps, foot, time, manners[plan.robot].stride.lift))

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
  g1: [-0.3, 0.25, 0, 0.35, 0, 0, 0],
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
  if (phase.kind === 'free') {
    const k = ease(u)
    angles = phase.from.map((from, side) => from.map((v, i) => v + (phase.to[side][i] - v) * k)) as Pair<number[]>
    // The arm on the side of the leg that is behind goes ahead.
    angles.forEach((a, side) => {
      const forward = (side ? -1 : 1) * trunk.swing
      a[manner.shoulder] -= SWING * forward
      a[manner.elbow] -= FLEX * forward
    })
  } else if (phase.kind === 'close' || phase.kind === 'open') {
    const v = phase.kind === 'open' ? u : 1 - u
    palms = palmsAt(plan.grip!, phase.box, openAt(phase.open, v))
  } else if (phase.kind === 'press') {
    palms = palmsAt(plan.grip!, phase.box)
  } else if (phase.kind === 'carry') {
    angles = phase.angles
    box = within(chestOf(model, trunk), phase.ride)
  } else if (phase.kind === 'lift' || phase.kind === 'lower') {
    box = boxBetween(chestOf(model, trunk), phase.ride, phase.rest, phase.kind === 'lower' ? u : 1 - u)
    palms = palmsAt(plan.grip!, box)
  }
  const chest = palms && chestOf(model, trunk)
  arms.forEach((arm, side) => {
    let own = angles?.[side]
    if (palms && chest) {
      const s = solveLimb(model, arm, chest, palms[side], holding(plan.robot)[side])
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
  const { hold } = model
  if (!hold) return
  const shut = plan.arms.reduce((sum, p) => {
    if (p.kind !== 'close' && p.kind !== 'open') return sum
    return sum + (p.kind === 'close' ? 1 : -1) * ease((time - p.start) / p.seconds)
  }, 0)
  model.groups.fingers.forEach((list, side) => list.forEach((j, i) => (q[j] = hold[side][i] * shut + (1 - shut) * open(model, j, hold[side][i]))))
}
/** Open fingers are straight, except for the thumb, which stays out of the way. */
const open = (model: HumanoidModel, j: number, held: number) => (model.joints[j].name.includes('thumb') ? held : 0)

/** All links in the cell at one moment. */
export const linksAt = (plan: HumanoidPlan, moment: Moment): Pose[] => bodyPoses(humanoids[plan.robot], moment)
