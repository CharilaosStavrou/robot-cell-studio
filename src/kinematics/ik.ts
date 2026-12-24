/**
 * Inverse kinematics: bounded Levenberg-Marquardt, followed along the way to the target.
 *
 * Every candidate is clamped to the joint limits, so a returned pose is always one
 * the arm is allowed to take. The arm walks to the target in small steps, each inside a
 * box around the pose before it, so it keeps its posture. Only when that fails are other
 * postures tried, and only when those fail too is the target called out of reach.
 */
import { linkPoses, toolPoseFrom } from './fk.ts'
import type { Pose } from './fk.ts'
import {
  add, clamp, cross, distance, norm, quatFromAxisAngle, quatMul, rotate, rotationError, scale, sub,
} from './math.ts'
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
  /** Largest change allowed for any joint, in radians. */
  box = Infinity,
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

  const low = model.joints.map(({ min }, i) => Math.max(min, start[i] - box))
  const high = model.joints.map(({ max }, i) => Math.min(max, start[i] + box))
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
      if ((q[i] <= low[i] && grad[i] < 0) || (q[i] >= high[i] && grad[i] > 0)) continue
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
      const shorten = biggest > MAX_STEP ? MAX_STEP / biggest : 1
      const next = q.slice()
      free.forEach((i, r) => {
        next[i] = clamp(q[i] + dq[r] * shorten, low[i], high[i])
      })
      const trial = evaluate(next)
      if (trial.cost < state.cost) {
        stepSize = biggest * shorten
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
  /** True when no solution near the current pose existed and the arm had to swing round. */
  postureChanged: boolean
  /** After a change of posture: every posture that does it, the closest first. */
  options: number[][]
}

const SEEDS = 14
/** One step of the walk to the target: tool travel, tool turn, and joint travel allowed. */
const STEP_METRES = 0.02
const STEP_RADIANS = 0.12
export const STEP_JOINT = 0.25
const MAX_STEPS = 60
/** More than this for one step of the tool counts as a change of posture. */
export const POSTURE_CHANGE = 0.4

/** Solves near `start` only: the wanted angle if it can be held, otherwise the smallest tilt. */
function solveNear(model: RobotModel, start: readonly number[], target: Pose): IkResult {
  const exact = solveLocal(model, start, target, HOLD_ANGLE, 40, STEP_JOINT)
  if (poseOk(exact)) return exact
  const tilted = solveLocal(model, start, target, PREFER_ANGLE, 40, STEP_JOINT)
  if (positionOk(tilted)) return tilted
  const left = STEP_JOINT - travel(tilted.q, start)
  return solveLocal(model, tilted.q, target, IGNORE_ANGLE, 30, Math.max(left, 0.02))
}

/**
 * While the tool moves, its travel sets the number of steps, so a tilted tool straightens
 * up gradually. Only a turn on the spot is counted by its angle.
 */
function stepsTo(from: Pose, target: Pose): number {
  const d = distance(from.pos, target.pos)
  const far = d > POSITION_TOLERANCE ? d / STEP_METRES : norm(rotationError(from.quat, target.quat)) / STEP_RADIANS
  return clamp(Math.ceil(far), 1, MAX_STEPS)
}

/** Walks the tool from where it is to the target in small steps, keeping the arm's posture. */
function walk(model: RobotModel, current: readonly number[], target: Pose): IkResult {
  const from = toolPoseFrom(model, linkPoses(model, current))
  const move = sub(target.pos, from.pos)
  const turn = rotationError(from.quat, target.quat)
  const angle = norm(turn)
  const steps = stepsTo(from, target)
  let q = current as number[]
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    q = solveNear(model, q, {
      pos: add(from.pos, scale(move, t)),
      quat: angle < 1e-9 ? target.quat : quatMul(quatFromAxisAngle(scale(turn, 1 / angle), angle * t), from.quat),
    }).q
  }
  return solveNear(model, q, target)
}

/**
 * The successes over all seeds, the one closest to the current pose first. A new posture that
 * starts on a joint limit is soon a dead end again, so it costs extra.
 */
function successes(
  model: RobotModel,
  current: readonly number[],
  target: Pose,
  weight: number,
  done: (r: IkResult) => boolean,
  count = SEEDS,
): IkResult[] {
  const found: { r: IkResult; cost: number }[] = []
  for (const seed of [current, ...seedPoses(model, count)]) {
    const r = solveLocal(model, seed, target, weight)
    if (!done(r) || found.some((f) => travel(f.r.q, r.q) < 0.05)) continue
    const swing = travel(r.q, current)
    found.push({ r, cost: swing + (swing > POSTURE_CHANGE && jointsAtLimit(model, r.q).length > 0 ? 1 : 0) })
  }
  return found.sort((a, b) => a.cost - b.cost).map((f) => f.r)
}

const report = (status: ReachStatus, r: IkResult, options: IkResult[] = []): TargetSolution => ({
  status,
  q: r.q,
  gap: r.positionError,
  tilt: status === 'ok' ? 0 : r.rotationError,
  postureChanged: options.length > 0,
  options: options.map((o) => o.q),
})

/**
 * Find the pose for a tool target. The order is: keep the posture and the tool angle; keep
 * the posture and tilt the tool; change posture. `lockAngle` forbids the tilt.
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
  const near = certainlyTooFar ? null : walk(model, current, target)

  if (near && poseOk(near)) return report('ok', near)
  if (near && positionOk(near) && !lockAngle) return report('tilted', near)
  if (near) {
    // No way to get there in this posture. Take the closest one that works, and hold the
    // tool angle too unless that costs a much bigger swing than the tilt it saves.
    // Position alone is the easier question, so a "no" there settles it.
    const loose = positionOk(near) ? [near] : successes(model, current, target, IGNORE_ANGLE, positionOk)
    const exact = loose.length ? successes(model, current, target, HOLD_ANGLE, poseOk) : []
    const changed = (list: IkResult[]) => (travel(list[0].q, current) > POSTURE_CHANGE ? list : [])
    if (
      exact.length &&
      (lockAngle || travel(exact[0].q, current) < travel(loose[0].q, current) + 0.5 + loose[0].rotationError)
    ) {
      return report('ok', exact[0], changed(exact))
    }
    if (loose.length && lockAngle) return { ...report('angle-locked', loose[0]), q: current.slice(), gap: 0 }
    if (loose.length) return report('tilted', loose[0], changed(loose))
  }
  // Out of reach: stretch toward the target without changing posture.
  const box = STEP_JOINT * stepsTo(toolPoseFrom(model, linkPoses(model, current)), target)
  return report('out-of-reach', solveLocal(model, current, target, IGNORE_ANGLE, 60, box))
}

/** Every posture found that holds the wanted tool angle, the closest to the current pose first. */
export const solvePostures = (model: RobotModel, current: readonly number[], target: Pose, seeds = SEEDS): number[][] =>
  successes(model, current, target, HOLD_ANGLE, poseOk, seeds).map((r) => r.q)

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
