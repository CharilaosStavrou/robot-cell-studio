/** "Which robot fits?": payload, reach at both ends with the real solver, and the order. */
import { describe, expect, it } from 'vitest'
import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import { assess, freeSpotOn, gripHeight, gripPoses, onSurface, placedPart, rank } from '../src/cell/fit.ts'
import type { Fit } from '../src/cell/fit.ts'
import { STAND_HEIGHT, armHits, overlaps } from '../src/cell/check.ts'
import { kinds, presets } from '../src/cell/items.ts'
import type { Item, Kind } from '../src/cell/items.ts'
import { checkPart } from '../src/cell/load.ts'
import { toolPose } from '../src/kinematics/fk.ts'
import { distance, rotate } from '../src/kinematics/math.ts'
import { armModel, models, robotIds } from '../src/robots/models.ts'

const home = { x: 0, y: 0, turn: 0 }
const item = (kind: Kind, id: string, x: number, y: number, more: Partial<Item> = {}): Item => ({
  id, kind, x, y, z: 0, turn: 0, size: [...kinds[kind].size], ...more,
})
/** A block on a conveyor in front of the arm, and a table to its left. */
function scene(weight: number, far = 0, size = presets.metal.size) {
  const conveyor = item('conveyor', 'conveyor-1', 0.6, 0, { turn: 90 })
  const table = item('table', 'table-1', 0, 0.7 + far)
  const part = item('box', 'box-1', 0.6, -0.1, { z: 0.75, turn: 90, size: [...size], weight })
  const items = [conveyor, table, part]
  const fits = rank(robotIds.map((id) => assess(id, part, placedPart(part, table, 0, -0.1), home, items)))
  return { items, part, table, fits, of: (id: string) => fits.find((f) => f.robot === id)! }
}
const order = (fits: Fit[]) => fits.map((f) => `${f.robot} ${f.verdict}`)

describe('which robot fits', () => {
  it('ranks by payload when every arm gets there', () => {
    // 4.5 kg and the gripper: too much for the arms rated 3 and 5 kg.
    const { fits, of } = scene(4.5)
    expect(order(fits).slice(0, 2)).toEqual(['ur10e fits', 'iiwa14 fits'])
    expect(fits.slice(2).every((f) => f.verdict === 'no')).toBe(true)
    expect(of('ur5e').reasons.map((r) => r.kind)).toEqual(['fail', 'pass', 'pass'])
    expect(of('ur5e').reasons[0].text).toBe('Too heavy: 5.4 kg of 5 kg, including the gripper')
  })

  it('puts the smallest arm with load to spare first, and arms near their limit after it', () => {
    const { fits } = scene(1.6) // 2.5 kg in all: 84 % of the Panda, 51 % of the 5 kg arms
    const verdicts = Object.fromEntries(fits.map((f) => [f.robot, f.verdict]))
    expect(verdicts.panda).toBe('tight')
    expect(fits.at(-1)!.robot).toBe('panda')
    expect(fits.slice(0, 3).map((f) => f.check.payload)).toEqual([5, 5, 5])
    expect(fits[0].robot).toBe('ur5e') // the shortest of the three
  })

  it('fails an arm that is strong enough but too short, and says by how much', () => {
    const { of } = scene(4.5, 0.45)
    expect(of('ur10e').verdict).not.toBe('no')
    expect(of('iiwa14').verdict).toBe('no')
    expect(of('iiwa14').reasons.map((r) => r.kind)).toEqual(['pass', 'pass', 'fail'])
    expect(of('iiwa14').reasons[2].text).toMatch(/^Reaches the destination only with the gripper tilted by \d+°$/)
    expect(scene(4.5, 1.2).of('iiwa14').reasons[2].text).toMatch(/^Cannot reach the destination: about \d+ mm short$/)
  })

  it('says no for every arm when the gripper cannot hold the part', () => {
    const { fits } = scene(1, 0, [0.2, 0.15, 0.12])
    expect(fits.some((f) => f.check.ok)).toBe(false)
    expect(fits[0].verdict).toBe('gripper')
    expect(fits[0].check.problems[0].text).toContain('Too wide for the gripper')
  })

  it('uses the same check as the payload bar', () => {
    const { fits, part } = scene(3.3)
    for (const f of fits) expect(f.check).toEqual(checkPart(part, f.robot))
  })

  it('only passes poses that hold the part, inside the joint limits and without a collision', () => {
    const { fits, part, items } = scene(0.5)
    const others = items.filter((i) => i !== part)
    for (const f of fits) {
      const model = armModel(f.robot, true)
      const { joints } = f.pick
      if (!joints) throw new Error(`${f.robot} should reach this part`)
      const tool = toolPose(model, joints)
      const want = [part.x, part.y, part.z + gripHeight(part) - STAND_HEIGHT] as [number, number, number]
      expect(distance(tool.pos, want), f.robot).toBeLessThan(5e-4)
      expect(rotate(tool.quat, [0, 0, 1])[2]).toBeLessThan(-0.99999)
      // The fingers close along Y of the tool: here across the 80 mm side, which lies along X.
      expect(Math.abs(rotate(tool.quat, [0, 1, 0])[0])).toBeGreaterThan(0.9999)
      joints.forEach((q, i) => {
        expect(q).toBeGreaterThanOrEqual(model.joints[i].min)
        expect(q).toBeLessThanOrEqual(model.joints[i].max)
      })
      const hits = armHits({ model: f.robot, gripper: true, closed: false, joints }, home, others)
      if (!f.pick.hits) expect([hits.self, hits.floor, hits.stand, hits.items]).toEqual([[], [], [], []])
    }
  })

  it('does not depend on where the cell stands or how it is turned', () => {
    const { part, table, items, of } = scene(4.5)
    const spin = <T extends { x: number; y: number; turn: number }>(i: T): T => ({ ...i, x: 3 - i.y, y: 1 + i.x, turn: i.turn + 90 })
    const moved = items.map(spin)
    const f = assess('ur10e', spin(part), placedPart(part, spin(table), 0, -0.1), spin(home), moved)
    expect(f.verdict).toBe(of('ur10e').verdict)
    expect(f.reasons).toEqual(of('ur10e').reasons)
  })

  it('warns when the arm only gets there by touching something', () => {
    const { part, table, items } = scene(1)
    const wall = item('fence', 'fence-1', 0.6, -0.1, { size: [1.5, 0.05, 1.8] })
    const f = assess('ur5e', part, placedPart(part, table, 0, -0.1), home, [...items, wall])
    expect(f.verdict).toBe('touches')
    expect(f.reasons[1].kind).toBe('warn')
    expect(f.reasons[1].text).toContain('runs into Fence 1')
  })
})

describe('destination', () => {
  const table = item('table', 'table-1', 1, 0)
  const part = item('box', 'box-1', 5, 5)
  it('stays on the surface, and next to what stands there already', () => {
    expect(onSurface(part, table, 9, 0)).toEqual([0.5, 0])
    expect(freeSpotOn(part, table, [table, part])).toEqual([0, 0])
    const taken = item('box', 'box-2', 1, 0, { z: 0.75 })
    const [x, y] = freeSpotOn(part, table, [table, part, taken])
    expect(overlaps([table, taken, placedPart(part, table, x, y)], { x: -5, y: 0, turn: 0 })).toEqual([])
    expect(Math.hypot(x, y)).toBeLessThan(0.25)
  })
  it('can be gripped across both sides only when both are narrow enough', () => {
    expect(gripPoses(part, home).length).toBe(2)
    expect(gripPoses({ ...part, size: [0.08, 0.05, 0.05] }, home).length).toBe(4)
  })
})

describe.each(examples)('example "$title"', ({ cell }) => {
  it('is a valid cell without overlaps or collisions', () => {
    const r = readCell(writeCell(cell))
    expect(r.ok && r.cell).toEqual({ ...cell, task: cell.task ?? null, job: cell.job ?? { moves: [] } })
    expect(overlaps(cell.items, cell.robot)).toEqual([])
    expect(armHits({ ...cell.robot }, cell.robot, cell.items)).toEqual({ self: [], floor: [], stand: [], items: [] })
    // Swapping the arm must not start with a collision either. Next to a machine there is no such pose for every
    // arm, so production offers one: see line.test.ts.
    for (const model of cell.line?.machine ? [] : robotIds) {
      const hits = armHits({ model, gripper: true, closed: false, joints: models[model].ready }, cell.robot, cell.items)
      expect(hits, model).toEqual({ self: [], floor: [], stand: [], items: [] })
    }
  })
  it.runIf(cell.task)('is too heavy for the UR5e, which could reach it, and fine for another arm', () => {
    const { part: id, to, x, y } = cell.task!
    const [part, table] = [id, to].map((i) => cell.items.find((o) => o.id === i)!)
    const fits = rank(robotIds.map((r) => assess(r, part, placedPart(part, table, x, y), cell.robot, cell.items)))
    console.log(fits.map((f) => `${f.robot.padEnd(8)} ${f.verdict.padEnd(8)} ${f.reasons.map((r) => r.text).join('; ')}`).join('\n'))
    const ur5e = fits.find((f) => f.robot === 'ur5e')!
    expect(ur5e.reasons.map((r) => r.kind)).toEqual(['fail', 'pass', 'pass'])
    expect(fits[0].verdict).toBe('fits')
  })
})
