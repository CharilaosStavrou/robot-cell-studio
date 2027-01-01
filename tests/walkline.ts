/** Lines that a humanoid does, for the tests, and a second check of a shift that uses none of the planner's shortcuts. */
import { expect } from 'vitest'
import type { Kit, LineInput } from '../src/cell/acts.ts'
import { STAND_HEIGHT, itemSolids } from '../src/cell/check.ts'
import { kinds, presets, toCell } from '../src/cell/items.ts'
import type { Item, Kind } from '../src/cell/items.ts'
import type { Line } from '../src/cell/line.ts'
import { lineFrame } from '../src/cell/lineFrame.ts'
import type { LineFrame } from '../src/cell/lineFrame.ts'
import type { Run } from '../src/cell/production.ts'
import { setEngine } from '../src/cell/walker.ts'
import { anyTouch, armSolids, solid } from '../src/collision/arm.ts'
import type { Solid } from '../src/collision/arm.ts'
import { bodyPoses, frameOf } from '../src/humanoid/body.ts'
import { engine } from '../src/humanoid/engine.ts'
import { planWalkerLine } from '../src/humanoid/line.ts'
import type { Pose } from '../src/kinematics/fk.ts'
import { add, distance, rotate } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { humanoids } from '../src/robots/humanoids.ts'
import { models } from '../src/robots/models.ts'

export const thing = (id: string, kind: Kind, x: number, y: number, turn = 0, size: Item['size'] = [...kinds[kind].size]): Item => ({ id, kind, x, y, z: 0, turn, size })
export const lineOf = (more: Partial<Line> = {}): Line => ({
  by: 'humanoid', from: 'conveyor-1', machine: null, to: 'pallet-1', part: { make: 'large', size: [...presets.large.size], weight: presets.large.weight },
  belt: { speed: 0.2, interval: 20 }, machining: 45, pace: 0.5, stack: { columns: 2, rows: 2, layers: 2 }, change: 60,
  trip: { count: 4, away: 60 }, battery: { start: 1, low: 0.2, full: 0.9 }, hours: 8, ...more,
})
/** The arm stands at the origin and does nothing. The belt ends in front of the pallet. */
export const cellFor = (who: 'apollo' | 'g1', more: Partial<Line> = {}, change: (items: Item[]) => Item[] = (i) => i): LineInput => ({
  robot: 'ur10e', gripper: true, joints: models.ur10e.ready.slice(), place: { x: 0, y: 0, turn: 0 },
  items: change([
    thing('conveyor-1', 'conveyor', 3, 2.4, 0, [2.8, 0.5, 0.75]), thing('pallet-1', 'pallet', 5.4, -0.2), thing(`${who}-1`, who, 6.6, 1.2, 180), thing('battery-1', 'battery', 7.9, 2.6, -90),
  ]),
  line: lineOf(more),
})

setEngine(engine)
export const good = (input: LineInput): Kit => {
  const r = planWalkerLine(input)
  if (!r.ok) throw new Error(r.why)
  return r.kit
}

/** Goes through a stretch of the shift as it is shown, and checks what the eye would check. */
export function play(input: LineInput, kit: Kit, run: Run, from: number, to: number, dt: number) {
  const { robot, id } = kit.walker!
  const model = humanoids[robot]
  const under = (i: number): boolean => i >= 0 && (model.palms.some((p) => p.link === i) || under(model.links[i].parent))
  const hands = new Set(model.links.flatMap((_, i) => (under(i) ? [i] : [])))
  const feet = new Set(model.soles.map((s) => s.link))
  const found = new Set<string>()
  const out = { found, carried: 0, atStation: 0, frames: 0, slide: 0, sink: 0 }
  const { links, gripper } = armSolids(models[input.robot], input.joints, 0, input.hand)
  // In a comparison the humanoid has the cell for itself.
  const arm = input.alone ? [] : [...links.flat(), ...gripper].map((s) => solid(s.points.map((p): Vec3 => [...toCell(input.place, p[0], p[1]), p[2] + STAND_HEIGHT])))
  const { size } = input.line.part
  const cardboard = ({ pos, quat }: Pose): Solid =>
    solid([-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c): Vec3 => add(pos, rotate(quat, [a * (size[0] / 2 - 0.001), b * (size[1] / 2 - 0.001), size[2] / 2 + c * (size[2] / 2 - 0.001)]))))))
  let before: LineFrame | null = null
  const landed: (Vec3 | null)[] = [null, null]
  for (let t = from; t <= to; t += dt) {
    const f = lineFrame(kit, run, input.line, t)
    out.frames++
    const { moment } = f.walker!
    const poses = bodyPoses(model, moment)
    const body = model.links.map((l, i) => l.shapes.map((s) => solid(s.map((p) => add(poses[i].pos, rotate(poses[i].quat, p))))))
    const box = f.carried ? cardboard(f.carried) : null
    if (box) out.carried++
    if (anyTouch(body.flat(), arm, 0)) found.add('the arm that stands still')
    if (box && anyTouch([box], arm, 0)) found.add('the box and the arm')
    for (const item of f.items) {
      if (item.id === id || item.id === f.carried?.id) continue
      const solids = itemSolids(item, 0.001)
      body.forEach((pieces, i) => anyTouch(pieces, solids, 0) && found.add(`${model.links[i].name}${hands.has(i) ? ' (hand)' : ''} and ${item.id} at ${t.toFixed(1)} s`))
      if (box && anyTouch([box], solids, 0)) found.add(`the box and ${item.id} at ${t.toFixed(1)} s`)
    }
    body.forEach((pieces, i) => !feet.has(i) && pieces.some((s) => s.low![2] < 0) && found.add(`${model.links[i].name} in the floor`))
    model.soles.forEach((sole, side) => {
      const at = frameOf(poses, sole).pos
      out.sink = Math.max(out.sink, -at[2])
      if (at[2] > 0.001) return void (landed[side] = null)
      if (landed[side]) out.slide = Math.max(out.slide, Math.hypot(at[0] - landed[side]![0], at[1] - landed[side]![1]))
      else landed[side] = at
    })
    if (before) {
      // Nothing jumps: not the body, not a joint, not a box. A box on a belt moves with the belt, and a new one comes in at its start.
      const was = before.walker!.moment
      expect(distance(moment.root.pos, was.root.pos), `body at ${t.toFixed(2)} s`).toBeLessThan(1.5 * dt)
      expect(Math.max(...moment.q.map((v, j) => Math.abs(v - was.q[j]))), `joints at ${t.toFixed(2)} s`).toBeLessThan(7.01 * dt)
      const old = new Map(before.items.map((i) => [i.id, i]))
      for (const i of f.items) {
        const o = i.id.startsWith('part-') ? old.get(i.id) : undefined
        if (o) expect(Math.hypot(i.x - o.x, i.y - o.y, i.z - o.z), `${i.id} at ${t.toFixed(2)} s`).toBeLessThan(1.6 * dt + 0.002)
      }
    }
    const station = f.items.find((i) => i.kind === 'battery')
    if (station && ['swap', 'charging', 'spare'].includes(f.now.arm.why)) {
      out.atStation++
      // It stands in front of it and looks at it.
      const [x, y] = toCell(station, 0, -station.size[1] / 2)
      const [dx, dy] = [x - moment.root.pos[0], y - moment.root.pos[1]]
      expect(Math.hypot(dx, dy)).toBeLessThan(0.75)
      const ahead = rotate(moment.root.quat, [1, 0, 0])
      expect((ahead[0] * dx + ahead[1] * dy) / Math.hypot(dx, dy)).toBeGreaterThan(0.95)
      expect(f.carried ?? null).toBe(null)
    }
    before = f
  }
  return out
}
