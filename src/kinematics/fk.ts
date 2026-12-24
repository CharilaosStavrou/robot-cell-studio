import { add, quatFromAxisAngle, quatMul, rotate } from './math.ts'
import type { Quat, Vec3 } from './math.ts'
import type { PartModel, ToolFrame } from './model.ts'

type WithTool = PartModel & { tool: ToolFrame }

export interface Pose {
  pos: Vec3
  quat: Quat
}

/** World pose of every link, in the robot base frame. Parents always come before children. */
export function linkPoses(model: PartModel, q: readonly number[]): Pose[] {
  const out: Pose[] = []
  for (const link of model.links) {
    const parent = link.parent < 0 ? null : out[link.parent]
    let quat = link.quat
    if (link.joint !== null) {
      quat = quatMul(quat, quatFromAxisAngle(model.joints[link.joint].axis, q[link.joint]))
    }
    out.push(
      parent
        ? { pos: add(parent.pos, rotate(parent.quat, link.pos)), quat: quatMul(parent.quat, quat) }
        : { pos: link.pos, quat },
    )
  }
  return out
}

export function toolPoseFrom(model: WithTool, poses: Pose[]): Pose {
  const link = poses[model.tool.link]
  return {
    pos: add(link.pos, rotate(link.quat, model.tool.pos)),
    quat: quatMul(link.quat, model.tool.quat),
  }
}

export const toolPose = (model: WithTool, q: readonly number[]): Pose =>
  toolPoseFrom(model, linkPoses(model, q))

/** Height of the lowest corner of the moving links, in the robot base frame. */
export function lowestPoint(model: PartModel, q: readonly number[]): number {
  const poses = linkPoses(model, q)
  let low = Infinity
  model.links.forEach((link, i) => {
    if (link.parent < 0) return
    for (const p of link.shapes.flat()) low = Math.min(low, poses[i].pos[2] + rotate(poses[i].quat, p)[2])
  })
  return low
}

/** Height of the highest corner of the arm, in the robot base frame. */
export function highestPoint(model: PartModel, q: readonly number[]): number {
  const poses = linkPoses(model, q)
  return Math.max(...model.links.flatMap((link, i) => link.shapes.flat().map((p) => poses[i].pos[2] + rotate(poses[i].quat, p)[2])))
}
