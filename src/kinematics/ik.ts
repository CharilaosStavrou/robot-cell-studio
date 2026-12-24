/**
 * Inverse kinematics: bounded Levenberg-Marquardt with a multi-start fallback.
 *
 * Every candidate is clamped to the joint limits, so a returned pose is always one
 * the arm is allowed to take. When the local solver fails, other starting poses are
 * tried before the target is called out of reach.
 */
import { linkPoses, toolPoseFrom } from './fk.ts'
import type { Pose } from './fk.ts'
import { clamp, cross, distance, norm, rotate, rotationError, sub } from './math.ts'
import type { Vec3 } from './math.ts'
import type { RobotModel } from './model.ts'

export const POSITION_TOLERANCE = 2e-4 // 0.2 mm
export const ROTATION_TOLERANCE = 2e-3 // about 0.1 degrees

export interface IkResult {
  q: number[]
  positionError: number
  rotationError: number
}

/** Metres per radian: how a rotation error is weighed against a position error. */
const HOLD_ANGLE = 0.3
const PREFER_ANGLE = 0.01
const IGNORE_ANGLE = 0

/** Solve the symmetric positive definite system A x = b in place (Cholesky). */
function solveSpd(A: number[][], b: number[]): number[] | null {
  const n = b.length
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j]
      for (let k = 0; k < j; k++) s -= A[i][k] * A[j][k]
      if (i === j) {
        if (s <= 0) return null
        A[i][i] = Math.sqrt(s)
      } else A[i][j] = s / A[j][j]
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) b[i] -= A[i][k] * b[k]
    b[i] /= A[i][i]
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i] -= A[k][i] * b[k]
    b[i] /= A[i][i]
  }
  return b
}

export function solveLocal(
  model: RobotModel,
  start: readonly number[],
  target: Pose,
  angleWeight = HOLD_ANGLE,
  maxIterations = 60,
): IkResult {
  const n = model.joints.length
  const w = angleWeight
  // Pulls redundant joints toward the start pose, so a 7-axis arm does not drift.
  const REST = 1e-6
  const MAX_STEP = 0.35

  const evaluate = (q: number[]) => {
    const poses = linkPoses(model, q)
    const tool = toolPoseFrom(model, poses)
    const ep = sub(target.pos, tool.pos)
    const er = rotationError(tool.quat, target.quat)
    let rest = 0
    for (let i = 0; i < n; i++) rest += (q[i] - start[i]) ** 2
    const cost =
      ep[0] ** 2 + ep[1] ** 2 + ep[2] ** 2 + w * w * (er[0] ** 2 + er[1] ** 2 + er[2] ** 2) + REST * rest
    return { poses, tool, ep, er, cost }
  }

  let q = start.map((v, i) => clamp(v, model.joints[i].min, model.joints[i].max))
  let state = evaluate(q)
  let lambda = 1e-3

  for (let it = 0; it < maxIterations; it++) {
    // Jacobian columns, tool-point position and rotation.
    const cols: number[][] = Array.from({ length: n }, () => [0, 0, 0, 0, 0, 0])
    model.links.forEach((link, i) => {
      if (link.joint === null) return
      const axis = rotate(state.poses[i].quat, model.joints[link.joint].axis)
      const lin = cross(axis, sub(state.tool.pos, state.poses[i].pos))
      cols[link.joint] = [lin[0], lin[1], lin[2], w * axis[0], w * axis[1], w * axis[2]]
    })
    const e = [...state.ep, w * state.er[0], w * state.er[1], w * state.er[2]]
    const grad = cols.map((c, i) => {
      let g = REST * (start[i] - q[i])
      for (let k = 0; k < 6; k++) g += c[k] * e[k]
      return g
    })
    // A joint resting on a limit and pushed outward is frozen for this step.
    const free: number[] = []
    for (let i = 0; i < n; i++) {
      const { min, max } = model.joints[i]
      if ((q[i] <= min && grad[i] < 0) || (q[i] >= max && grad[i] > 0)) continue
      free.push(i)
    }
    if (free.length === 0) break

    let improved = false
    let stepSize = 0
    for (let attempt = 0; attempt < 8; attempt++) {
      const A = free.map((a, r) =>
        free.slice(0, r + 1).map((b) => {
          let s = 0
          for (let k = 0; k < 6; k++) s += cols[a][k] * cols[b][k]
          return a === b ? s + REST + lambda : s
        }),
      )
      const dq = solveSpd(A, free.map((i) => grad[i]))
      if (!dq) {
        lambda *= 5
        continue
      }
      const biggest = Math.max(...dq.map(Math.abs))
      const scale = biggest > MAX_STEP ? MAX_STEP / biggest : 1
      const next = q.slice()
      free.forEach((i, r) => {
        next[i] = clamp(q[i] + dq[r] * scale, model.joints[i].min, model.joints[i].max)
      })
      const trial = evaluate(next)
      if (trial.cost < state.cost) {
        stepSize = biggest * scale
        q = next
        state = trial
        lambda = Math.max(lambda / 5, 1e-9)
        improved = true
        break
      }
      lambda = Math.min(lambda * 5, 1e3)
    }
    if (!improved || stepSize < 1e-7) break
  }
  return { q, positionError: norm(state.ep), rotationError: norm(state.er) }
}

const positionOk = (r: IkResult) => r.positionError < POSITION_TOLERANCE
const poseOk = (r: IkResult) => positionOk(r) && r.rotationError < ROTATION_TOLERANCE

/** Deterministic starting poses spread over the joint ranges. */
export function seedPoses(model: RobotModel, count: number): number[][] {
  const seeds: number[][] = [model.ready.slice()]
  let s = 12345
  const random = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
  while (seeds.length < count) {
    seeds.push(
      model.joints.map(({ min, max }) => {
        // Stay within half a turn: poses beyond that repeat the same shapes.
        const lo = Math.max(min, -Math.PI)
        const hi = Math.min(max, Math.PI)
        return lo + (hi - lo) * random()
      }),
    )
  }
  return seeds
}

const travel = (a: readonly number[], b: readonly number[]) =>
  Math.max(...a.map((v, i) => Math.abs(v - b[i])))

export type ReachStatus =
  /** Position and tool angle both reached. */
  | 'ok'
  /** Position reached, but the tool had to tilt. */
  | 'tilted'
  /** Position reachable only with another tool angle, and the angle is locked. */
  | 'angle-locked'
  /** No allowed joint position gets the tool there. */
  | 'out-of-reach'

export interface TargetSolution {
  status: ReachStatus
  q: number[]
  /** Metres between the tool and the target. */
  gap: number
  /** Radians between the tool angle and the wanted angle. */
  tilt: number
}

const SEEDS = 14

/** Best result over the current pose and the seeds; keeps the current arm shape when it can. */
function solveGlobal(
  model: RobotModel,
  current: readonly number[],
  target: Pose,
  weight: number,
  done: (r: IkResult) => boolean,
): IkResult {
  const local = solveLocal(model, current, target, weight)
  if (done(local)) return local
  let best = local
  let bestDone = false
  for (const seed of seedPoses(model, SEEDS)) {
    const r = solveLocal(model, seed, target, weight)
    if (done(r)) {
      if (!bestDone || travel(r.q, current) < travel(best.q, current)) best = r
      bestDone = true
    } else if (!bestDone && r.positionError < best.positionError - 0.002) best = r
  }
  return best
}

/**
 * Find the pose for a tool target. `lockAngle` refuses to tilt the tool; otherwise the
 * tool keeps the wanted angle where possible and tilts as little as it can elsewhere.
 */
export function solveTarget(
  model: RobotModel,
  current: readonly number[],
  target: Pose,
  lockAngle = false,
): TargetSolution {
  const { center, radius } = model.reach
  // Cheap, certain rejection: beyond the largest distance the flange can ever have.
  const certainlyTooFar = distance(target.pos, center) > radius + 0.002

  if (!certainlyTooFar) {
    const local = solveLocal(model, current, target, HOLD_ANGLE)
    if (poseOk(local)) return { status: 'ok', q: local.q, gap: local.positionError, tilt: 0 }
    // Position alone is the easier question, so a "no" here settles it.
    const loose = solveGlobal(model, current, target, IGNORE_ANGLE, positionOk)
    if (!positionOk(loose)) {
      return { status: 'out-of-reach', q: loose.q, gap: loose.positionError, tilt: loose.rotationError }
    }
    const exact = solveGlobal(model, current, target, HOLD_ANGLE, poseOk)
    if (poseOk(exact)) return { status: 'ok', q: exact.q, gap: exact.positionError, tilt: 0 }
    if (lockAngle) {
      return { status: 'angle-locked', q: current.slice(), gap: 0, tilt: loose.rotationError }
    }
    // Tilt as little as possible, but do not swing the whole arm round to save a few degrees.
    const effort = (r: IkResult) => r.rotationError + 0.15 * travel(r.q, current)
    const options = [local.q, exact.q, loose.q]
      .map((q) => solveLocal(model, q, target, PREFER_ANGLE))
      .map((r) => solveLocal(model, r.q, target, IGNORE_ANGLE))
      .filter(positionOk)
      .sort((a, b) => effort(a) - effort(b))
    const pick = options[0] ?? loose
    return { status: 'tilted', q: pick.q, gap: pick.positionError, tilt: pick.rotationError }
  }
  const nearest = solveLocal(model, current, target, IGNORE_ANGLE)
  return { status: 'out-of-reach', q: nearest.q, gap: nearest.positionError, tilt: nearest.rotationError }
}

/** Joints that sit on one of their limits. */
export const jointsAtLimit = (model: RobotModel, q: readonly number[], margin = 1e-3): number[] =>
  model.joints.flatMap((j, i) => (q[i] <= j.min + margin || q[i] >= j.max - margin ? [i] : []))

/** Largest distance from the reach centre to the flange, by random search and refinement. */
export function measureReach(model: RobotModel, center: Vec3): number {
  let best = 0
  for (const seed of seedPoses(model, 200)) {
    let q = seed
    let d = distance(toolPoseFrom(model, linkPoses(model, q)).pos, center)
    for (let step = 0.4; step > 1e-5; ) {
      let better = false
      for (let i = 0; i < q.length; i++) {
        for (const s of [step, -step]) {
          const next = q.slice()
          next[i] = clamp(q[i] + s, model.joints[i].min, model.joints[i].max)
          const nd = distance(toolPoseFrom(model, linkPoses(model, next)).pos, center)
          if (nd > d + 1e-12) {
            q = next
            d = nd
            better = true
          }
        }
      }
      if (!better) step /= 2
    }
    best = Math.max(best, d)
  }
  return best
}
