/**
 * Collision checks for the arm, with simplified shapes: every link is a few convex pieces.
 * The pieces wrap the real shape, so a check can warn a little early, by design.
 */
import { linkPoses, toolPoseFrom } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { add, distance, rotate } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { PartModel, RobotModel } from '../kinematics/model.ts'
import { gripper, gripperAngles } from '../robots/models.ts'
import { gap, touches } from './gjk.ts'

/** A convex piece in place, with a ball around it for quick rejection. */
export interface Solid {
  points: Vec3[]
  center: Vec3
  radius: number
}

export function solid(points: Vec3[]): Solid {
  const low = [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k])))
  const high = [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k])))
  const center = low.map((v, k) => (v + high[k]) / 2) as Vec3
  return { points, center, radius: Math.max(...points.map((p) => distance(p, center))) }
}

export const solidsTouch = (a: Solid, b: Solid, margin = 0) =>
  distance(a.center, b.center) < a.radius + b.radius + margin &&
  (margin > 0 ? gap(a.points, b.points, margin) < margin : touches(a.points, b.points))

/**
 * Links closer than this count as touching. It covers what the simplified shapes cut off.
 * Links two joints apart always sit close together, so they get no margin.
 */
const SELF_MARGIN = 0.005
const marginFor = (a: number, b: number) => (b - a > 2 ? SELF_MARGIN : 0)

/** A piece that moves. Most checks end at the ball around it, so its points are placed only when asked for. */
class Moved implements Solid {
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
function piecesOf(part: PartModel): Solid[][] {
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

export interface ArmSolids {
  /** Pieces of each link, in the robot base frame. */
  links: Solid[][]
  /** Pieces of the gripper, or an empty list. */
  gripper: Solid[]
}

/** `flange` is the bare arm: its tool frame is where the gripper is bolted on. */
export function armSolids(flange: RobotModel, q: readonly number[], grip: number | null): ArmSolids {
  const poses = linkPoses(flange, q)
  if (grip === null) return { links: placeLinks(flange, poses), gripper: [] }
  const mount = toolPoseFrom(flange, poses)
  return { links: placeLinks(flange, poses), gripper: handAt(grip).map((p) => new Moved(p, mount)) }
}

export const anyTouch = (a: Solid[], b: Solid[], margin = 0) => a.some((x) => b.some((y) => solidsTouch(x, y, margin)))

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
