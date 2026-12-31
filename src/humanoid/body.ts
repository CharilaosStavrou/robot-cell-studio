/** The whole body of a humanoid in one pose: where every link is, what it weighs, where it is balanced. */
import { linkPoses } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { add, quatMul, rotate, scale } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { HumanoidModel, ToolFrame } from '../kinematics/model.ts'

/** Where the pelvis is, and the angle of every joint. */
export interface BodyPose {
  root: Pose
  q: number[]
}

export const within = (outer: Pose, { pos, quat }: Pose): Pose => ({ pos: add(outer.pos, rotate(outer.quat, pos)), quat: quatMul(outer.quat, quat) })

/** Every link in the frame that `root` is given in. */
export const bodyPoses = (model: HumanoidModel, { root, q }: BodyPose): Pose[] => linkPoses(model, q).map((p) => within(root, p))

/** A palm or a sole. */
export const frameOf = (poses: readonly Pose[], frame: ToolFrame): Pose => within(poses[frame.link], frame)

export interface Mass {
  kg: number
  at: Vec3
}
/** The common centre of several masses. */
export function together(masses: readonly Mass[]): Mass {
  const kg = masses.reduce((sum, m) => sum + m.kg, 0)
  return { kg, at: scale(masses.reduce((sum, m) => add(sum, scale(m.at, m.kg)), [0, 0, 0] as Vec3), 1 / kg) }
}
export const bodyMass = (model: HumanoidModel, poses: readonly Pose[]): Mass =>
  together(model.links.map((l, i) => ({ kg: l.mass, at: add(poses[i].pos, rotate(poses[i].quat, l.com)) })))

export type Point2 = [number, number]
/** Corners of the outline around points, counter-clockwise. */
export function outline(points: readonly Point2[]): Point2[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (a: Point2, b: Point2, c: Point2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const half = (list: Point2[]) => {
    const out: Point2[] = []
    for (const p of list) {
      while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}
/** Metres from a point to the nearest edge of an outline. Negative outside. */
export function inside(ring: readonly Point2[], [x, y]: readonly [number, number, ...number[]]): number {
  return Math.min(
    ...ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length]
      return ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1])
    }),
  )
}
/** The area around the feet that stand on the floor, in the cell. Their poses are those of the soles. */
export const support = (model: HumanoidModel, soles: readonly (Pose | null)[]): Point2[] =>
  outline(
    soles.flatMap((sole, side) =>
      sole ? model.soles[side].outline.map(([x, y]) => add(sole.pos, rotate(sole.quat, [x, y, 0])).slice(0, 2) as Point2) : [],
    ),
  )
