import type { Quat, Vec3 } from './math.ts'

/** One rigid link. `pos`/`quat` place it in its parent at joint angle zero. */
export interface LinkSpec {
  name: string
  parent: number
  pos: Vec3
  quat: Quat
  /** Index into `joints`, or null for a fixed link. */
  joint: number | null
  /** Extreme points of the link geometry, in the link frame (floor check). */
  hull: Vec3[]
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
export interface RobotModel {
  id: string
  source: { repo: string; commit: string; file: string; hiddenLettering: string[] }
  links: LinkSpec[]
  joints: JointSpec[]
  tool: ToolFrame
  /** Pose the app starts in. */
  ready: number[]
  reach: {
    /** Origin of joint 2, which is the centre of the reach dome. */
    center: Vec3
    /** Largest distance from that centre to the tool flange, found numerically. */
    radius: number
  }
  geometry: { triangles: number; bytes: number }
}
