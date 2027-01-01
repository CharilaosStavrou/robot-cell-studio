/** How far the arm gets with the tool pointing straight down, for the circle on the plan. */
import { toolPose } from '../kinematics/fk.ts'
import { solveTarget } from '../kinematics/ik.ts'
import { aimDown } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { armModel } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { STAND_HEIGHT } from './check.ts'

const known = new Map<string, number | null>()

/**
 * Walks outward from the arm until the solver finds no pose. `height` is measured from the
 * floor. Null when the tool cannot point down at that height at all.
 */
export function downReach(id: RobotId, gripper: boolean, height: number, hand?: Hand): number | null {
  const key = `${id} ${hand ?? gripper} ${Math.round(height * 100)}`
  if (known.has(key)) return known.get(key)!
  const model = armModel(id, gripper, hand)
  const start = toolPose(model, model.ready)
  const quat = aimDown(start.quat)
  let q = model.ready
  const works = (r: number) => {
    const s = solveTarget(model, q, { pos: [r, start.pos[1], height - STAND_HEIGHT] as Vec3, quat }, true)
    if (s.status !== 'ok') return false
    q = s.q
    return true
  }
  const across = Math.abs(start.pos[1])
  let good: number | null = null
  for (let r = 0.3; r < model.reach.radius; r += 0.04) {
    if (works(r)) good = r
    else if (good !== null) break
  }
  if (good !== null) for (let step = 0.02; step > 0.002; step /= 2) if (works(good + step)) good += step
  const result = good === null ? null : Math.hypot(good, across)
  known.set(key, result)
  return result
}

/** Corners of the outline around points on the floor plan, in order. */
export function outline(points: readonly (readonly [number, number])[]): [number, number][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]) as [number, number][]
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const p of list) {
      while (out.length >= 2) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]]
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half(sorted.reverse())]
}
