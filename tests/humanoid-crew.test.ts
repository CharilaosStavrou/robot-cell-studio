/**
 * Plans of cells where a humanoid works together with the arm and the mobile robot, played in
 * small steps and measured again apart from the planner.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { STAND_HEIGHT, itemSolids } from '../src/cell/check.ts'
import { setEngine } from '../src/cell/walker.ts'
import { toCell } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import { frameAt } from '../src/cell/planner.ts'
import type { Frame, Plan, PlanInput } from '../src/cell/planner.ts'
import { anyTouch, armSolids, solid } from '../src/collision/arm.ts'
import type { Solid } from '../src/collision/arm.ts'
import { bodyPoses } from '../src/humanoid/body.ts'
import { planAll } from '../src/humanoid/crew.ts'
import { engine } from '../src/humanoid/engine.ts'
import { add, distance, norm, quatFromAxisAngle, quatMul, rotate, rotationError, toRad } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { humanoids } from '../src/robots/humanoids.ts'
import { models } from '../src/robots/models.ts'
import { readFileSync } from 'node:fs'
import { examples } from '../src/cell/examples.ts'
import { planInputOf } from '../src/cell/stored.ts'
import { alone, handOver, inTheMiddle, loading, meeting, shared, tables, withMobile } from './humanoid-cells.ts'

setEngine(engine)
const STEP = 0.02

const cardboard = (size: Item['size'], { pos, quat }: { pos: Vec3; quat: Frame['held'] extends infer H | null ? (H extends { quat: infer Q } ? Q : never) : never }): Solid => {
  const half = size.map((v) => v / 2 - 0.001)
  return solid([-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c): Vec3 => add(pos, rotate(quat, [a * half[0], b * half[1], size[2] / 2 + c * half[2]]))))))
}

const cells: { name: string; input: PlanInput; waits: boolean; stored?: string }[] = [
  { name: 'the example that comes with its plan', input: planInputOf(examples.find((e) => e.id === 'humanoid')!.cell)!, waits: false, stored: 'humanoid' },
  { name: 'Apollo alone', input: alone, waits: false },
  { name: 'Apollo, who puts a box in the middle of a pallet', input: inTheMiddle, waits: false },
  { name: 'the G1 alone, from table to table', input: tables, waits: false },
  { name: 'the G1 and the arm at one table', input: shared, waits: false },
  { name: 'the G1 brings a box for the arm', input: handOver, waits: true },
  { name: 'the G1 and the arm, who put boxes on the same table', input: meeting, waits: true },
  { name: 'Apollo and the MiR250, whose ways cross', input: withMobile, waits: true },
  { name: 'Apollo, the arm and the MiR250', input: loading, waits: false },
]
describe.each(cells)('$name', ({ input, waits, stored }) => {
  let plan: Plan
  beforeAll(() => {
    // The very file that visitors get.
    if (stored) return void (plan = JSON.parse(readFileSync(`src/cell/plans/${stored}.json`, 'utf8')).task.plan)
    const result = planAll(input)
    if (!result.ok) throw new Error(result.why)
    ;({ plan } = result)
  })

  it('keeps the robots apart, and everybody out of everything that stands there', () => {
    const model = humanoids[plan.walker!.robot]
    const size = new Map(input.items.map((i) => [i.id, i.size]))
    const under = (i: number): boolean => i >= 0 && (model.palms.some((p) => p.link === i) || under(model.links[i].parent))
    const hands = new Set(model.links.flatMap((_, i) => (under(i) ? [i] : [])))
    const feet = new Set(model.soles.map((s) => s.link))
    const found = new Set<string>()
    let last: Frame | null = null
    let nearest = Infinity
    for (let t = 0; t <= plan.seconds; t += STEP) {
      const f = frameAt(plan, t)
      const { moment } = f.walker!
      const poses = bodyPoses(model, moment)
      const body = model.links.map((l, i) => l.shapes.map((s) => solid(s.map((p) => add(poses[i].pos, rotate(poses[i].quat, p))))))
      const all = body.flat()
      const placed = (s: Solid) => solid(s.points.map((p): Vec3 => [...toCell(input.place, p[0], p[1]), p[2] + STAND_HEIGHT]))
      const { links, gripper } = armSolids(models[plan.robot], f.joints, f.grip)
      const arm = [...links.flat(), ...gripper].map(placed)
      const [held, carried] = [f.held, f.carried].map((h) => h && cardboard(size.get(h.id)!, h))
      nearest = Math.min(nearest, Math.hypot(moment.root.pos[0] - input.place.x, moment.root.pos[1] - input.place.y))
      if (anyTouch(arm, all, 0)) found.add('the arm and the humanoid')
      if (held && anyTouch([held], all, 0)) found.add('what the arm holds and the humanoid')
      if (carried && anyTouch([carried], arm, 0)) found.add('what the humanoid holds and the arm')
      for (const item of f.items) {
        if (item.id === plan.walker!.id || item.id === f.held?.id || item.id === f.carried?.id) continue
        const solids = itemSolids(item, 0.001)
        body.forEach((pieces, i) => {
          if (anyTouch(pieces, solids, 0)) found.add(`${model.links[i].name}${hands.has(i) ? ' (hand)' : ''} and ${item.id}`)
        })
        if (carried && anyTouch([carried], solids, 0)) found.add(`the box and ${item.id}`)
      }
      body.forEach((pieces, i) => !feet.has(i) && pieces.some((s) => s.low![2] < 0) && found.add(`${model.links[i].name} in the floor`))
      if (last) {
        // Nothing jumps from one moment to the next: not the body, not a joint, not a box.
        expect(distance(moment.root.pos, last.walker!.moment.root.pos)).toBeLessThan(1.5 * STEP)
        expect(Math.max(...moment.q.map((v, j) => Math.abs(v - last!.walker!.moment.q[j])))).toBeLessThan(7.01 * STEP)
        for (const { id } of input.items) {
          const at = (g: Frame) => (g.held?.id === id ? g.held.pos : g.carried?.id === id ? g.carried.pos : ((i) => [i.x, i.y, i.z] as Vec3)(g.items.find((i) => i.id === id)!))
          if (id !== plan.walker!.id) expect(distance(at(f), at(last))).toBeLessThan(2.1 * STEP + 0.002)
        }
      }
      last = f
    }
    console.log(`${plan.seconds.toFixed(1)} s, the humanoid came within ${nearest.toFixed(2)} m of the arm base, waits ${JSON.stringify(plan.walker!.waits)}`)
    expect([...found]).toEqual([])
    if (waits) expect(plan.walker!.waits.arm + plan.walker!.waits.walker).toBeGreaterThan(1)
  })

  it('leaves every box where it was taught to go', () => {
    const end = frameAt(plan, plan.seconds)
    expect(end.held).toBeNull()
    expect(end.carried).toBeNull()
    const last = new Map(input.moves.filter((m) => m.to !== 'mir-1').map((m) => [m.part, m]))
    for (const m of last.values()) {
      const [part, to] = [m.part, m.to].map((id) => end.items.find((i) => i.id === id)!)
      const [x, y] = toCell(to, m.x, m.y)
      expect(Math.hypot(part.x - x, part.y - y)).toBeLessThan(0.0005)
      expect(part.z).toBeCloseTo(to.z + to.size[2], 5)
      // The same way round, or turned by half a turn, which looks the same.
      const off = norm(rotationError(quatFromAxisAngle([0, 0, 1], toRad(part.turn)), quatMul(quatFromAxisAngle([0, 0, 1], toRad(to.turn)), quatFromAxisAngle([0, 0, 1], toRad(m.turn)))))
      expect(Math.min(off, Math.abs(off - Math.PI))).toBeLessThan(0.001)
    }
  })
})
