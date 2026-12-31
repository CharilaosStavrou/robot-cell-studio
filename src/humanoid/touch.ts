/** Collision checks for a humanoid, with the same simplified shapes and the same strictness as for the arms. */
import { Moved, anyTouch, piecesOf, solidsTouch } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import type { Pose } from '../kinematics/fk.ts'
import type { HumanoidModel } from '../kinematics/model.ts'

/** Metres kept between two parts of the body that are not in the same joint. The arms use the same. */
export const SELF_MARGIN = 0.005

/** The pieces of every link, in place. */
export const bodySolids = (model: HumanoidModel, poses: readonly Pose[]): Solid[][] =>
  piecesOf(model).map((pieces, i) => pieces.map((p) => new Moved(p, poses[i])))

/** Pairs of links that touch or come too close to each other. */
export const selfTouch = (model: HumanoidModel, solids: readonly Solid[][], margin = SELF_MARGIN): [number, number][] =>
  model.selfPairs.flatMap(([a, b, pieces]): [number, number][] =>
    (pieces ? pieces.some(([i, j]) => solidsTouch(solids[a][i], solids[b][j], margin)) : anyTouch(solids[a], solids[b], margin)) ? [[a, b]] : [],
  )
