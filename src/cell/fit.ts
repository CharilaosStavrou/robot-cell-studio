/** "Which robot fits?": the same part and the same two places, tried with every arm. */
import { armSolids } from '../collision/arm.ts'
import { toolPose } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { solvePostures, solveTarget } from '../kinematics/ik.ts'
import { quatFromAxisAngle, quatMul, rotate, toDeg, toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { catalog } from '../robots/catalog.ts'
import { GRIPPER_CLOSED, armModel, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { STAND_HEIGHT, armHits, itemsOverlap } from './check.ts'
import type { ArmHits, Place } from './check.ts'
import { halfExtent, surfaces, toCell, toItem, wrapTurn } from './items.ts'
import type { Item } from './items.ts'
import { checkPart, fitsFingers, percent } from './load.ts'
import type { PartCheck } from './load.ts'
import { armPhrases } from './words.ts'

/** A part and where it has to go: a point on another item, in the frame of that item. */
export interface Task {
  part: string
  to: string | null
  x: number
  y: number
}

/** The part as it would stand at the destination. */
export function placedPart(part: Item, to: Item, x: number, y: number, turn = 0): Item {
  const [cx, cy] = toCell(to, x, y)
  return { ...part, x: cx, y: cy, z: to.z + surfaces(to)[0].z, turn: wrapTurn(to.turn + turn) }
}

/** Keeps a part inside the surface it is put on, as far as it fits. */
export function onSurface(part: Item, to: Item, x: number, y: number, turn = 0): [number, number] {
  const { at, half } = surfaces(to)[0]
  const own = halfExtent(turn, part.size[0], part.size[1])
  const keep = (v: number, k: 0 | 1) => {
    const room = Math.max(0, half[k] - own[k])
    return at[k] + Math.min(room, Math.max(-room, v - at[k]))
  }
  return [keep(x, 0), keep(y, 1)]
}

/** The free spot closest to a point of a surface (its middle, if none is given), or that point when it is full. */
export function freeSpotOn(part: Item, to: Item, items: readonly Item[], want?: [number, number]): [number, number] {
  const { at: middle, half } = surfaces(to)[0]
  const at = want ?? middle
  const others = items.filter((i) => i.id !== part.id && i.id !== to.id)
  const step = 0.05
  const [nx, ny] = [0, 1].map((k) => Math.floor(Math.max(0, half[k] - part.size[k] / 2) / step))
  const spots: [number, number][] = want ? [want] : []
  for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) spots.push([middle[0] + i * step, middle[1] + j * step])
  spots.sort((a, b) => Math.hypot(a[0] - at[0], a[1] - at[1]) - Math.hypot(b[0] - at[0], b[1] - at[1]))
  return spots.find(([x, y]) => !others.some((o) => itemsOverlap(placedPart(part, to, x, y), o))) ?? [at[0], at[1]]
}

/** How far the fingers stick out past the point between them, in metres. They reach farthest while closing. */
const TIP = (() => {
  const { ready } = models.ur5e
  const { pos, quat } = toolPose(armModel('ur5e', true), ready)
  const ahead = rotate(quat, [0, 0, 1])
  const closing = [0, 0.2, 0.4, 0.6, 0.8].map((k) => k * GRIPPER_CLOSED).concat(GRIPPER_CLOSED)
  const tips = closing.flatMap((angle) => armSolids(models.ur5e, ready, angle).gripper.flatMap((s) => s.points))
  return Math.max(...tips.map((p) => (p[0] - pos[0]) * ahead[0] + (p[1] - pos[1]) * ahead[1] + (p[2] - pos[2]) * ahead[2]))
})()
/** The fingers take a part this far below its top, or in the middle when it is lower. */
const GRIP_DEPTH = 0.03
const AIR = 0.003

/** Height of the grip above the underside of a part. The fingertips stay clear of what it stands on. Cups lie on its top. */
export const gripHeight = (part: Pick<Item, 'size'>, hand?: Hand) =>
  hand ? part.size[2] : Math.max(TIP + AIR, part.size[2] - Math.min(GRIP_DEPTH, part.size[2] / 2))

/** The sides of a part the fingers can close across, the narrower one first. */
export function gripSides({ size }: Pick<Item, 'size'>, hand?: Hand): (0 | 1)[] {
  const narrow = size[0] < size[1] ? 0 : 1
  // The vacuum gripper is square, so it can hold a part turned either way.
  if (hand) return [narrow, narrow ? 0 : 1]
  return ([narrow, 1 - narrow] as (0 | 1)[]).filter((k, i) => i === 0 || fitsFingers(size[k]))
}

/** Every way to take a part from above, in the robot base frame: across each side that fits, both ways round. */
export function gripPoses(part: Item, place: Place, hand?: Hand): Pose[] {
  const [x, y] = toItem(place, part.x, part.y)
  const pos: Vec3 = [x, y, part.z + gripHeight(part, hand) - STAND_HEIGHT]
  return gripSides(part, hand).flatMap((k) =>
    [0, 180].map((flip): Pose => {
      // The fingers close along Y of the tool, and Z of the tool points down.
      const yaw = toRad(part.turn - place.turn + (k === 1 ? 0 : 90) + flip)
      return { pos, quat: quatMul(quatFromAxisAngle([0, 0, 1], yaw), [1, 0, 0, 0]) }
    }),
  )
}

export interface Reach {
  ok: boolean
  /** A pose that holds the part here, if there is one. */
  joints: number[] | null
  /** What the arm touches in the best pose found, or null when that pose is free. */
  hits: ArmHits | null
  /** When it does not get there: millimetres missing, or degrees the gripper would have to tilt. */
  short: number
  tilt: number
}

/** More starting poses than while dragging, because a wrong "no" is worse here than a short wait. */
export const SEEDS = 40
const touching = (h: ArmHits) => h.self.length + h.floor.length + h.stand.length + h.items.length

/** Can the arm hold the part here, with the gripper pointing straight down? */
export function reachPart(robot: RobotId, part: Item, place: Place, items: readonly Item[], hand?: Hand): Reach {
  const model = armModel(robot, true, hand)
  const others = items.filter((i) => i.id !== part.id)
  const poses = gripPoses(part, place, hand)
  let best: { joints: number[]; hits: ArmHits; count: number } | null = null
  for (const pose of poses) {
    for (const joints of solvePostures(model, model.ready, pose, SEEDS)) {
      const hits = armHits({ model: robot, gripper: true, hand, closed: false, joints }, place, others)
      const count = touching(hits)
      if (count === 0) return { ok: true, joints, hits: null, short: 0, tilt: 0 }
      if (!best || count < best.count) best = { joints, hits, count }
    }
  }
  if (best) return { ok: true, joints: best.joints, hits: best.hits, short: 0, tilt: 0 }
  const near = poses.map((pose) => solveTarget(model, model.ready, pose))
  const tilted = near.filter((n) => n.status !== 'out-of-reach')
  return {
    ok: false,
    joints: null,
    hits: null,
    short: tilted.length ? 0 : Math.ceil(Math.min(...near.map((n) => n.gap)) * 1000),
    tilt: tilted.length ? Math.ceil(toDeg(Math.min(...tilted.map((n) => n.tilt)))) : 0,
  }
}

export type Verdict = 'fits' | 'tight' | 'touches' | 'gripper' | 'no'
export interface Reason {
  kind: 'pass' | 'warn' | 'fail'
  text: string
}
export interface Fit {
  robot: RobotId
  verdict: Verdict
  check: PartCheck
  pick: Reach
  drop: Reach
  /** What was checked and how it went: load, part, destination. */
  reasons: Reason[]
}

function reachReason(robot: RobotId, r: Reach, where: string, items: readonly Item[]): Reason {
  if (r.ok && !r.hits) return { kind: 'pass', text: `Reaches ${where}` }
  if (r.hits) return { kind: 'warn', text: `Reaches ${where}, but ${armPhrases(robot, r.hits, items)[0]}` }
  if (r.short) return { kind: 'fail', text: `Cannot reach ${where}: about ${r.short} mm short` }
  return { kind: 'fail', text: `Reaches ${where} only with the gripper tilted by ${r.tilt}°` }
}

/** Checks one arm on the place of the robot: rated load, then both ends of the task. */
export function assess(robot: RobotId, part: Item, dropped: Item, place: Place, items: readonly Item[], hand?: Hand): Fit {
  const check = checkPart(part, robot, true, hand)
  const pick = reachPart(robot, part, place, items, hand)
  const drop = reachPart(robot, dropped, place, items, hand)
  const load = check.problems.find((p) => p.what === 'arm' || p.what === 'unverified')
  const share = check.share === null ? '' : ` (${percent(check.share)})`
  const reasons: Reason[] = [
    { kind: load ? 'fail' : check.level === 'amber' ? 'warn' : 'pass', text: load ? load.text : check.text + share },
    reachReason(robot, pick, 'the part', items),
    reachReason(robot, drop, 'the destination', items),
  ]
  const verdict: Verdict = reasons.some((r) => r.kind === 'fail')
    ? 'no'
    : !check.ok
      ? 'gripper'
      : pick.hits || drop.hits
        ? 'touches'
        : check.level === 'amber'
          ? 'tight'
          : 'fits'
  return { robot, verdict, check, pick, drop, reasons }
}

const ORDER: Verdict[] = ['fits', 'tight', 'touches', 'gripper', 'no']
/**
 * Best first: arms that do the job with load to spare, then those near their limit, then
 * those that touch something. Among equals the smallest arm comes first, because a larger one
 * is not needed. Arms that fail come last: fewest failures first, then the lowest load against payload.
 */
export function rank(fits: readonly Fit[]): Fit[] {
  const fails = (f: Fit) => f.reasons.filter((r) => r.kind === 'fail').length
  const spec = (f: Fit, k: 'payload' | 'reach') => catalog[f.robot].specs[k]?.value ?? Infinity
  return [...fits].sort(
    (a, b) =>
      ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) ||
      fails(a) - fails(b) ||
      (a.verdict === 'no' ? (a.check.share ?? 0) - (b.check.share ?? 0) : 0) ||
      spec(a, 'payload') - spec(b, 'payload') ||
      spec(a, 'reach') - spec(b, 'reach'),
  )
}
