/**
 * Moving the arm from one posture to another: how long it takes at a real joint speed, and
 * whether the way there is free. The whole movement is checked, not only where it ends.
 */
import { catalog } from '../robots/catalog.ts'
import { norm, toRad } from '../kinematics/math.ts'
import type { RobotModel } from '../kinematics/model.ts'
import { VACUUM, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { armHits } from './check.ts'
import type { ArmHits, ArmState, Place } from './check.ts'
import type { Item } from './items.ts'

/** Share of the highest joint speed in the datasheet that the fastest joint gets to. */
export const SPEED = 0.5
/** Peak of the speed curve below, against its average. */
const PEAK = 1.875
/** Starts and ends at rest, without a jerk. */
const ease = (t: number) => t * t * t * (10 + t * (6 * t - 15))

export interface Swing {
  /** Poses the arm passes through. It stops shortly in each. */
  via: number[][]
  /** Duration of each leg between two of them. */
  seconds: number[]
}

/** All joints start and stop together; the one with the most to do sets the time. */
export function legSeconds(robot: RobotId, a: readonly number[], b: readonly number[]): number {
  const { value } = catalog[robot].speeds
  return Math.max(...a.map((v, i) => Math.abs(b[i] - v) / (toRad(value[i]) * SPEED))) * PEAK
}
export const swingSeconds = (s: Swing) => s.seconds.reduce((a, b) => a + b, 0)

const between = (a: readonly number[], b: readonly number[], k: number) => a.map((v, i) => v + (b[i] - v) * k)

/** The pose this many seconds after the start. */
export function swingAt({ via, seconds }: Swing, time: number): number[] {
  let t = Math.max(0, time)
  for (let i = 0; i < seconds.length; i++) {
    if (t < seconds[i]) return between(via[i], via[i + 1], ease(t / seconds[i]))
    t -= seconds[i]
  }
  return via.at(-1)!.slice()
}

/** Metres that no point of the arm travels more than between two checks. */
export const CHECK_STEP = 0.02
/** For each joint, a distance that no point it moves is farther away than. */
const arms = { fingers: new Map<RobotModel, number[]>(), vacuum: new Map<RobotModel, number[]>() }
export function leverOf(model: RobotModel, held?: Hand): number[] {
  const all = arms[held ?? 'fingers']
  const known = all.get(model)
  if (known) return known
  // From the shapes of each link outward along the chain; the gripper sits on the last one.
  const hand = norm(model.tool.pos) + (held ? Math.hypot(VACUUM.half, VACUUM.half, VACUUM.height) : 0.2)
  const far = model.links.map((l) => Math.max(0, ...l.shapes.flat().map(norm)))
  far[model.tool.link] = Math.max(far[model.tool.link], hand)
  for (let i = model.links.length - 1; i > 0; i--) {
    const { parent, pos } = model.links[i]
    if (parent >= 0) far[parent] = Math.max(far[parent], norm(pos) + far[i])
  }
  const levers = model.joints.map((_, j) => far[model.links.findIndex((l) => l.joint === j)])
  all.set(model, levers)
  return levers
}

const keys = (h: ArmHits): string[] => [
  ...h.self.map((p) => `self ${p.join()}`),
  ...h.floor.map((l) => `floor ${l}`),
  ...h.stand.map((l) => `stand ${l}`),
  ...h.items.flatMap((i) => i.links.map((l) => `${i.id} ${l}`)),
]

/**
 * Walks along the straight line in joint space and returns the first new collision, or null
 * when the way is free. What the arm already touches at the start does not count until it has
 * let go of it, so an arm that stands in a table can still get out. The end must be free of
 * everything.
 */
export function pathHits(
  arm: ArmState,
  to: readonly number[],
  place: Place,
  items: readonly Item[],
): ArmHits | null {
  const end = armHits({ ...arm, joints: to.slice() }, place, items)
  if (keys(end).length > 0) return end
  const levers = leverOf(models[arm.model], arm.hand)
  const way = arm.joints.reduce((sum, v, i) => sum + Math.abs(to[i] - v) * levers[i], 0)
  const steps = Math.max(1, Math.ceil(way / CHECK_STEP))
  let old = new Set(keys(armHits(arm, place, items)))
  for (let i = 1; i < steps; i++) {
    const hits = armHits({ ...arm, joints: between(arm.joints, to, i / steps) }, place, items)
    const now = keys(hits)
    if (now.some((k) => !old.has(k))) return hits
    old = new Set(now)
  }
  return null
}

export type SwingPlan = { ok: true; swing: Swing } | { ok: false; hits: ArmHits }

/**
 * Picks the closest posture with a free way to it. When no straight way is free, it tries to
 * go through the start pose of the arm.
 */
export function planSwing(
  arm: ArmState,
  options: readonly (readonly number[])[],
  place: Place,
  items: readonly Item[],
): SwingPlan {
  const { ready } = models[arm.model]
  const make = (via: number[][]): SwingPlan => ({
    ok: true,
    swing: { via, seconds: via.slice(1).map((q, i) => legSeconds(arm.model, via[i], q)) },
  })
  let first: ArmHits | null = null
  for (const q of options) {
    const hits = pathHits(arm, q, place, items)
    if (!hits) return make([arm.joints, q.slice()])
    first ??= hits
  }
  if (pathHits(arm, ready, place, items) === null) {
    for (const q of options) {
      if (pathHits({ ...arm, joints: ready }, q, place, items) === null) return make([arm.joints, ready, q.slice()])
    }
  }
  return { ok: false, hits: first! }
}
