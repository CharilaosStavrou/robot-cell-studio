/** Plans: movement, timing, and collisions with the arm and the part it carries. */
import { describe, expect, it } from 'vitest'
import { isFree, loadCorners, obstacles, poseHits } from '../src/cell/check.ts'
import type { Item } from '../src/cell/items.ts'
import { frameAt, planJob } from '../src/cell/planner.ts'
import type { Plan } from '../src/cell/planner.ts'
import { ASSUMED } from '../src/cell/track.ts'
import { solid } from '../src/collision/arm.ts'
import { toolPose } from '../src/kinematics/fk.ts'
import { add, distance, rotate } from '../src/kinematics/math.ts'
import { armModel, fingerGap, models, robotIds } from '../src/robots/models.ts'

import { place, table, part, fence, move, input, pair, good, audit } from './task.ts'

describe('planning a task', () => {
  it.each(robotIds)('%s: plans, keeps to its limits and touches nothing', (robot) => {
    const gap = robot === 'ur10e' ? 0.75 : 0.62
    const plan = good(input(robot, pair(gap), [move(1, 'table-2', 0.05, -0.1)]))
    expect(plan.steps.map((s) => s.kind)).toEqual(['approach', 'grip', 'lift', 'move', 'place', 'release', 'retreat', 'return'])
    const seen = audit(plan)
    expect(seen.collisions).toEqual([])
    expect(seen.speed).toBeLessThanOrEqual(0.5 + 1e-3)
    // Half the datasheet speed, reached in no less than the assumed time.
    expect(seen.accel).toBeLessThanOrEqual((0.5 / ASSUMED.rampUp) * 1.05)
    expect(seen.jump).toBeLessThan(0.08)
    console.log(`${robot}: ${plan.seconds.toFixed(1)} s, top speed ${Math.round(seen.speed * 100)}% of the datasheet`)
  })

  it('puts the part exactly where it should go and ends where it started', () => {
    const items = pair()
    const plan = good(input('ur5e', items, [move(1, 'table-2', 0.05, -0.1)]))
    const placing = plan.steps.find((s) => s.kind === 'place')!
    const { held } = frameAt(plan, placing.start + placing.seconds - 1e-6)
    const goal = plan.worlds[1].find((i) => i.id === 'box-1')!
    expect(distance(held!.pos, [goal.x, goal.y, goal.z])).toBeLessThan(0.001)
    expect([goal.x, goal.y, goal.z]).toEqual([expect.closeTo(0.15, 6), expect.closeTo(0.52, 6), 0.6])
    // The turn differs from the goal only by half a turn, which looks the same on a block.
    const x = rotate(held!.quat, [1, 0, 0])
    expect(Math.abs(x[0])).toBeGreaterThan(0.9999)
    const last = frameAt(plan, plan.seconds)
    last.joints.forEach((q, j) => expect(Math.cos(q - models.ur5e.ready[j])).toBeCloseTo(1, 6))
    expect(items).toEqual(pair()) // the cell itself is not touched
  })

  it('closes the fingers to the real width of the part', () => {
    const plan = good(input('ur5e', pair(), [move(1, 'table-2')]))
    const lift = plan.steps.find((s) => s.kind === 'lift')!
    expect(fingerGap(frameAt(plan, lift.start + 0.1).grip) * 1000).toBeCloseTo(80, 1)
    const thin: Item = { ...part(1, 0.15, -0.5), size: [0.2, 0.03, 0.1] }
    const other = good(input('ur5e', [table(1, 0.1, -0.62), table(2, 0.1, 0.62), thin], [move(1, 'table-2')]))
    expect(fingerGap(frameAt(other, other.steps[2].start + 0.1).grip) * 1000).toBeCloseTo(30, 1)
  })

  it('takes the same time in the timeline as in its steps', () => {
    const plan = good(input('ur5e', pair(), [move(1, 'table-2')]))
    let at = 0
    for (const s of plan.steps) {
      expect(s.start).toBeCloseTo(at, 9)
      expect(s.legs.reduce((sum, l) => sum + l.seconds, 0)).toBeCloseTo(s.seconds, 9)
      at += s.seconds
    }
    expect(plan.seconds).toBeCloseTo(at, 9)
  })
})

describe('obstacles', () => {
  const moves = [move(1, 'table-2', 0.05, -0.1)]
  it('goes over a fence with the part, not through it', () => {
    const free = good(input('ur5e', pair(), moves))
    const wall = fence(0.8, -0.2, 0.8, 1)
    const plan = good(input('ur5e', [...pair(), wall], moves))
    expect(audit(plan).collisions).toEqual([])
    const top = (p: Plan) => Math.max(...p.steps.find((s) => s.kind === 'move')!.path.map((v) => v[2]))
    console.log(`highest point without the fence ${top(free).toFixed(2)} m, with it ${top(plan).toFixed(2)} m;`, plan.steps.find((s) => s.note)?.note)
  })

  it('sees a collision of the carried part that the empty arm would not have', () => {
    const items = pair()
    const plan = good(input('ur5e', items, moves))
    const step = plan.steps.find((s) => s.kind === 'move')!
    const f = frameAt(plan, step.start + step.seconds / 2)
    const at = f.held!.pos
    // A thin post that ends just below the fingers, inside the part.
    const post: Item = { id: 'box-9', kind: 'box', x: at[0], y: at[1], z: 0, turn: 0, size: [0.03, 0.03, at[2] + 0.015], weight: 1 }
    const world = obstacles(place, [post])
    expect(isFree(poseHits('ur5e', f.joints, f.grip, world))).toBe(true)
    const tool = toolPose(armModel('ur5e', true), f.joints)
    const l = plan.loads[0]
    const load = solid(loadCorners(items[2].size).map((c) => add(tool.pos, rotate(tool.quat, add(l.pos, rotate(l.quat, c))))))
    expect(poseHits('ur5e', f.joints, f.grip, world, load).load!.items).toEqual(['box-9'])
  })

  it('names what blocks every way, and never returns a plan for it', () => {
    // A lid 60 mm above the part.
    const lid = { ...table(3, 0.15, -0.5), size: [0.5, 0.4, 0.76] as Item['size'] }
    const r = planJob(input('ur5e', [...pair(), lid], moves))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.cause).toBe('way')
    expect(r.blocker).toBe('table-3')
    expect(r.why).toContain('Table 3')
  })
})
