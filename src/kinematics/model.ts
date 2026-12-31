import type { Quat, Vec3 } from './math.ts'

/** One rigid link. `pos`/`quat` place it in its parent at joint angle zero. */
export interface LinkSpec {
  name: string
  parent: number
  pos: Vec3
  quat: Quat
  /** Index into `joints`, or null for a fixed link. */
  joint: number | null
  /** Simplified shape for collision checks: convex pieces, as corner points in the link frame. */
  shapes: Vec3[][]
}

export interface JointSpec {
  name: string
  axis: Vec3
  min: number
  max: number
}

export interface ToolFrame {
  link: number
  pos: Vec3
  quat: Quat
}

/** Written by tools/convert-robots.mjs. Units: metres and radians, Z up, X forward. */
export interface PartModel {
  id: string
  source: { repo: string; commit: string; file: string; hiddenLettering: string[] }
  links: LinkSpec[]
  joints: JointSpec[]
  geometry: { triangles: number; bytes: number }
}

export interface RobotModel extends PartModel {
  tool: ToolFrame
  /** Pose the app starts in. */
  ready: number[]
  reach: {
    /** Origin of joint 2, which is the centre of the reach dome. */
    center: Vec3
    /** Largest distance from that centre to the tool flange, found numerically. */
    radius: number
    /** The same to the point between the gripper fingers. */
    gripperRadius: number
  }
  /** Pairs of links that can hit each other. */
  selfPairs: [number, number][]
}

export interface GripperModel extends PartModel {
  /** The point between the fingers. */
  tool: ToolFrame
  /** Angle of each joint as a multiple of the driver angle. */
  follow: number[]
}

/** A link with its mass and centre of mass, both from the source model. */
export interface BodyLink extends LinkSpec {
  mass: number
  com: Vec3
}
/** The plane a foot stands on: Z up, X ahead. */
export interface Sole extends ToolFrame {
  /** Corners of the area that rests on the floor, counter-clockwise. */
  outline: [number, number][]
}
/** Left first, then right. */
export type Pair<T> = [T, T]

/** A robot with two legs and two arms. Nothing holds its pelvis (link 0), so a pose says where that is too. */
export interface HumanoidModel extends PartModel {
  links: BodyLink[]
  /** Joint indices from the body outward. */
  groups: { waist: number[]; neck: number[]; legs: Pair<number[]>; arms: Pair<number[]>; fingers: Pair<number[]> }
  /** The link that carries both arms. */
  torso: number
  /** Standing pose of the source model. */
  ready: number[]
  /** Finger angles while it holds a box, for a robot that has finger joints. */
  hold?: Pair<number[]>
  /** The plane each hand rests on when it lies against a box: Z into the box, X along the fingers. */
  palms: Pair<ToolFrame>
  soles: Pair<Sole>
  /** Links that can hit each other. With a third entry, only these pairs of their pieces are checked. */
  selfPairs: ([number, number] | [number, number, [number, number][]])[]
}
