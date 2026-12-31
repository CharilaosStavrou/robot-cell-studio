/**
 * Collision checks for the arm, with simplified shapes: every link is a few convex pieces.
 * The pieces wrap the real shape, so a check can warn a little early, by design.
 */
import { linkPoses, toolPoseFrom } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { add, distance, rotate } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { PartModel, RobotModel } from '../kinematics/model.ts'
import { VACUUM, gripper, gripperAngles } from '../robots/models.ts'
import type { Hand } from '../robots/models.ts'
import { gap, touches } from './gjk.ts'

/** A convex piece in place, with a ball around it for quick rejection. */
export interface Solid {
  points: Vec3[]
  center: Vec3
  radius: number
  /** Opposite corners of the box around it, for pieces that do not move. */
  low?: Vec3
  high?: Vec3
}

export function solid(points: Vec3[]): Solid {
  const low = [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k]))) as Vec3
  const high = [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k]))) as Vec3
  const center = low.map((v, k) => (v + high[k]) / 2) as Vec3
  return { points, center, radius: Math.max(...points.map((p) => distance(p, center))), low, high }
}

/** Is a ball farther than `margin` from a box? Large flat things have a box that fits much better than a ball. */
function ballMisses({ center: c, radius }: Solid, { low, high }: Pick<Solid, 'low' | 'high'>, margin: number): boolean {
  if (!low || !high) return false
  const dx = Math.max(low[0] - c[0], 0, c[0] - high[0])
  const dy = Math.max(low[1] - c[1], 0, c[1] - high[1])
  const dz = Math.max(low[2] - c[2], 0, c[2] - high[2])
  const near = radius + margin
  return dx * dx + dy * dy + dz * dz > near * near
}
function apart(a: Solid, b: Solid, margin: number): boolean {
  const [p, q] = [a.center, b.center]
  const x = p[0] - q[0]
  const y = p[1] - q[1]
  const z = p[2] - q[2]
  const near = a.radius + b.radius + margin
  return x * x + y * y + z * z >= near * near || ballMisses(a, b, margin) || ballMisses(b, a, margin)
}

export const solidsTouch = (a: Solid, b: Solid, margin = 0) =>
  !apart(a, b, margin) &&
  (margin > 0 ? gap(a.points, b.points, margin) < margin : touches(a.points, b.points))

/**
 * Links closer than this count as touching. It covers what the simplified shapes cut off.
 * Links two joints apart always sit close together, so they get no margin.
 */
const SELF_MARGIN = 0.005
const marginFor = (a: number, b: number) => (b - a > 2 ? SELF_MARGIN : 0)

/** A piece that moves. Most checks end at the ball around it, so its points are placed only when asked for. */
export class Moved implements Solid {
  readonly center: Vec3
  readonly radius: number
  private readonly rest: Solid
  private readonly pose: Pose
  private placed: Vec3[] | null = null
  constructor(rest: Solid, pose: Pose) {
    this.rest = rest
    this.pose = pose
    this.radius = rest.radius
    this.center = add(pose.pos, rotate(pose.quat, rest.center))
  }
  get points(): Vec3[] {
    return (this.placed ??= this.rest.points.map((p) => add(this.pose.pos, rotate(this.pose.quat, p))))
  }
}

/** The pieces of a part, each in the frame of its link. */
const resting = new WeakMap<PartModel, Solid[][]>()
export function piecesOf(part: PartModel): Solid[][] {
  const pieces = resting.get(part) ?? part.links.map((l) => l.shapes.map(solid))
  resting.set(part, pieces)
  return pieces
}
const placeLinks = (part: PartModel, poses: Pose[]): Solid[][] =>
  piecesOf(part).map((pieces, i) => pieces.map((p) => new Moved(p, poses[i])))

/** The gripper at a finger angle, in the frame of the flange. Only a few angles are ever used at a time. */
const hands = new Map<number, Solid[]>()
function handAt(grip: number): Solid[] {
  const known = hands.get(grip)
  if (known) return known
  if (hands.size > 40) hands.clear()
  const pieces = placeLinks(gripper, linkPoses(gripper, gripperAngles(grip))).flat()
  hands.set(grip, pieces)
  return pieces
}

/** The vacuum gripper: its hub, and one flat piece around the frame and all cups. It ends just above the part it holds. */
const cups: Solid[] = (({ half, height, hub, plate, air }) => [
  solid(Array.from({ length: 16 }, (_, i): Vec3 => [hub * Math.cos((i * Math.PI) / 4), hub * Math.sin((i * Math.PI) / 4), i < 8 ? 0 : plate])),
  solid([-half, half].flatMap((x) => [-half, half].flatMap((y) => [plate, height - air].map((z): Vec3 => [x, y, z])))),
])(VACUUM)

export interface ArmSolids {
  /** Pieces of each link, in the robot base frame. */
  links: Solid[][]
  /** Pieces of the gripper, or an empty list. */
  gripper: Solid[]
}

/** `flange` is the bare arm: its tool frame is where the gripper is bolted on. */
export function armSolids(flange: RobotModel, q: readonly number[], grip: number | null, hand?: Hand): ArmSolids {
  const poses = linkPoses(flange, q)
  if (grip === null) return { links: placeLinks(flange, poses), gripper: [] }
  const mount = toolPoseFrom(flange, poses)
  return { links: placeLinks(flange, poses), gripper: (hand ? cups : handAt(grip)).map((p) => new Moved(p, mount)) }
}

/** The box around all pieces of something that does not move. Lists of moving pieces have none. */
const boxes = new WeakMap<Solid[], Pick<Solid, 'low' | 'high'>>()
function boxOf(pieces: Solid[]): Pick<Solid, 'low' | 'high'> {
  let box = boxes.get(pieces)
  if (!box) {
    const [lows, highs] = [pieces.flatMap((p) => (p.low ? [p.low] : [])), pieces.flatMap((p) => (p.high ? [p.high] : []))]
    const side = (list: Vec3[], pick: (...v: number[]) => number) => [0, 1, 2].map((k) => pick(...list.map((v) => v[k]))) as Vec3
    box = lows.length < pieces.length || !pieces.length ? {} : { low: side(lows, Math.min), high: side(highs, Math.max) }
    boxes.set(pieces, box)
  }
  return box
}
export function anyTouch(a: Solid[], b: Solid[], margin = 0): boolean {
  const box = b.length > 2 && !(b[0] instanceof Moved) ? boxOf(b) : null
  return a.some((x) => !(box && ballMisses(x, box, margin)) && b.some((y) => solidsTouch(x, y, margin)))
}

/** Index used for the gripper in the results, after the last link. */
export const gripperIndex = (model: PartModel) => model.links.length

/** Pairs of parts of the arm that pass through each other. */
export function selfHits(model: RobotModel, arm: ArmSolids): [number, number][] {
  const hits = model.selfPairs.filter(([a, b]) => anyTouch(arm.links[a], arm.links[b], marginFor(a, b)))
  if (arm.gripper.length > 0) {
    // The gripper is bolted to the last link and turns next to the one before it.
    const last = model.links.findLastIndex((l) => l.joint !== null)
    for (let i = 0; i < last - 1; i++) {
      if (anyTouch(arm.links[i], arm.gripper, SELF_MARGIN)) hits.push([i, gripperIndex(model)])
    }
  }
  return hits
}

/** Links that a part in the gripper touches. The ones that hold the gripper are left out. */
export function linksTouchingLoad(model: RobotModel, arm: ArmSolids, load: Solid[]): number[] {
  const last = model.links.findLastIndex((l) => l.joint !== null)
  return model.links.flatMap((_, i) => (i < last - 1 && anyTouch(arm.links[i], load, SELF_MARGIN) ? [i] : []))
}

/** Links (and the gripper) that touch any of the given solids. The fixed base is left out. */
export function linksTouching(model: RobotModel, arm: ArmSolids, obstacle: Solid[], margin = 0): number[] {
  const hits = model.links.flatMap((l, i) => (l.parent >= 0 && anyTouch(arm.links[i], obstacle, margin) ? [i] : []))
  if (anyTouch(arm.gripper, obstacle, margin)) hits.push(gripperIndex(model))
  return hits
}
