/** Cells, tasks and the second, independent check that the planner tests share. */
import { expect } from 'vitest'
import { isFree, loadCorners, obstacles, poseHits } from '../src/cell/check.ts'
import type { Place } from '../src/cell/check.ts'
import type { Move } from '../src/cell/job.ts'
import { presets } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import { frameAt, planJob } from '../src/cell/planner.ts'
import type { Plan, PlanInput } from '../src/cell/planner.ts'
import { solid } from '../src/collision/arm.ts'
import { toolPose } from '../src/kinematics/fk.ts'
import { add, rotate, toRad } from '../src/kinematics/math.ts'
import { catalog } from '../src/robots/catalog.ts'
import { armModel, models } from '../src/robots/models.ts'
import type { RobotId } from '../src/robots/models.ts'

export const place: Place = { x: 0, y: 0, turn: 0 }
export const table = (n: number, x: number, y: number, turn = 0): Item => ({ id: `table-${n}`, kind: 'table', x, y, z: 0, turn, size: [1, 0.6, 0.6] })
export const part = (n: number, x: number, y: number, z = 0.6, weight = 1): Item => ({ id: `box-${n}`, kind: 'box', x, y, z, turn: 0, size: [...presets.metal.size], weight, make: 'metal' })
export const fence = (x: number, y: number, w: number, h: number, turn = 0): Item => ({ id: 'fence-1', kind: 'fence', x, y, z: 0, turn, size: [w, 0.05, h] })
export const move = (n: number, to: string, x = 0, y = 0): Move => ({ part: `box-${n}`, to, x, y, turn: 0 })
export const input = (robot: RobotId, items: Item[], moves: Move[], more: Partial<PlanInput> = {}): PlanInput => ({
  robot, gripper: true, closed: false, joints: models[robot].ready.slice(), place, items, moves, ...more,
})
/** Two tables left and right of the robot, with a part on the first. */
export const pair = (gap = 0.62) => [table(1, 0.1, -gap), table(2, 0.1, gap), part(1, 0.15, -gap + 0.12)]
export const good = (i: PlanInput): Plan => {
  const r = planJob(i)
  if (!r.ok) throw new Error(r.why)
  return r.plan
}

/** Goes through a plan the way it is played and checks everything a second time, independently of the planner. */
export function audit(plan: Plan, dt = 0.02) {
  const { robot } = plan
  const { joints } = models[robot]
  const speeds = catalog[robot].speeds.value.map(toRad)
  let before: number[] | null = null
  let v0: number[] | null = null
  const out = { speed: 0, jump: 0, accel: 0, collisions: [] as string[] }
  for (let t = 0; t <= plan.seconds; t += dt) {
    const f = frameAt(plan, t)
    const kind = plan.steps[f.step].kind
    f.joints.forEach((q, j) => {
      expect(q).toBeGreaterThanOrEqual(joints[j].min - 1e-9)
      expect(q).toBeLessThanOrEqual(joints[j].max + 1e-9)
    })
    if (before) {
      const v = f.joints.map((q, j) => (q - before![j]) / dt)
      out.speed = Math.max(out.speed, ...v.map((x, j) => Math.abs(x) / speeds[j]))
      out.jump = Math.max(out.jump, ...v.map((x) => Math.abs(x) * dt))
      if (v0) out.accel = Math.max(out.accel, ...v.map((x, j) => Math.abs(x - v0![j]) / dt / speeds[j]))
      v0 = v
    }
    before = f.joints
    const moving = plan.loads[plan.steps[f.step].move]
    const inHand = kind !== 'move' && kind !== 'return' ? moving?.id : null
    const world = obstacles(plan.place, f.items.filter((i) => i.id !== f.held?.id && i.id !== inHand))
    const item = f.held && f.items.find((i) => i.id === f.held!.id)!
    const load = item && (() => {
      const tool = toolPose(armModel(robot, true, plan.hand), f.joints)
      const l = plan.loads[plan.steps[f.step].move]
      return solid(loadCorners(item.size).map((c) => add(tool.pos, rotate(tool.quat, add(l.pos, rotate(l.quat, c))))))
    })()
    const hits = poseHits(robot, f.joints, f.grip, world, load, 0, plan.hand)
    if (!isFree(hits)) out.collisions.push(`${t.toFixed(2)} ${kind} ${JSON.stringify(hits)}`)
  }
  return out
}

