/** Collision checks for a humanoid, with the same simplified shapes and the same strictness as for the arms. */
import { Moved, anyTouch, piecesOf, solid, solidsTouch } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import type { Pose } from '../kinematics/fk.ts'
import { add, rotate } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { HumanoidModel } from '../kinematics/model.ts'

/** Metres kept between two parts of the body that are not in the same joint. The arms use the same. */
export const SELF_MARGIN = 0.005

/** The pieces of every link in place, each link with a ball around all of it. */
export interface BodySolids {
  links: Solid[][]
  middle: Vec3[]
  radius: number[]
}
/** The ball around each link, in its own frame. */
const balls = new WeakMap<HumanoidModel, { center: Vec3; radius: number }[]>()
function ballsOf(model: HumanoidModel) {
  let found = balls.get(model)
  if (!found) balls.set(model, (found = model.links.map((l) => (l.shapes.length ? solid(l.shapes.flat()) : { center: [0, 0, 0] as Vec3, radius: 0 }))))
  return found
}
export function bodySolids(model: HumanoidModel, poses: readonly Pose[]): BodySolids {
  const around = ballsOf(model)
  return {
    links: piecesOf(model).map((pieces, i) => pieces.map((p) => new Moved(p, poses[i]))),
    middle: around.map((b, i) => add(poses[i].pos, rotate(poses[i].quat, b.center))),
    radius: around.map((b) => b.radius),
  }
}

/** Pairs of links that touch or come too close to each other. */
export function selfTouch(model: HumanoidModel, { links, middle, radius }: BodySolids, margin = SELF_MARGIN): [number, number][] {
  const out: [number, number][] = []
  for (const [a, b, pieces] of model.selfPairs) {
    const [p, q] = [middle[a], middle[b]]
    const near = radius[a] + radius[b] + margin
    if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 >= near * near) continue
    if (pieces ? pieces.some(([i, j]) => solidsTouch(links[a][i], links[b][j], margin)) : anyTouch(links[a], links[b], margin)) out.push([a, b])
  }
  return out
}

/** Does a link come closer than `margin` to any of these solids, which do not move? `box` holds all of them. */
export function linkTouches({ links, middle, radius }: BodySolids, link: number, others: Solid[], box: { low: Vec3; high: Vec3 } | null, margin: number): boolean {
  if (!links[link].length) return false
  if (box) {
    const c = middle[link]
    const away = c.reduce((sum, v, k) => sum + Math.max(box.low[k] - v, 0, v - box.high[k]) ** 2, 0)
    if (away > (radius[link] + margin) ** 2) return false
  }
  return anyTouch(links[link], others, margin)
}
export function boxAround(solids: readonly Solid[]): { low: Vec3; high: Vec3 } {
  const points = solids.flatMap((s) => [s.low!, s.high!])
  const side = (pick: (...v: number[]) => number) => [0, 1, 2].map((k) => pick(...points.map((p) => p[k]))) as Vec3
  return { low: side(Math.min), high: side(Math.max) }
}
