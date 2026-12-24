/** Weights, the shared "can this arm pick this part?" check, and weights in files. */
import { describe, expect, it } from 'vitest'
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { kinds, makes, newItem, presetOf, presets, weightOf } from '../src/cell/items.ts'
import { checkPart, kg } from '../src/cell/load.ts'
import { catalog, gripperSpecs } from '../src/robots/catalog.ts'
import { models, robotIds } from '../src/robots/models.ts'

const part = (weight: number, size: [number, number, number] = [0.12, 0.08, 0.06]) => ({ weight, size })
const problems = (...p: Parameters<typeof checkPart>) => checkPart(...p).problems.map((x) => x.what)

describe('load', () => {
  it('adds the datasheet weight of the gripper to the part', () => {
    expect(gripperSpecs.weight.value).toBe(0.925)
    expect(checkPart(part(4.5), 'ur5e').load).toBeCloseTo(5.425, 9)
    expect(checkPart(part(4.5), 'ur5e', false).load).toBe(4.5)
  })

  it('compares it with the rated payload of every arm', () => {
    for (const id of robotIds) {
      const payload = catalog[id].specs.payload!.value
      const most = payload - 0.925
      expect(checkPart(part(most), id).level, id).toBe('amber')
      expect(problems(part(most), id), id).not.toContain('arm')
      expect(checkPart(part(most + 0.001), id).level, id).toBe('red')
      expect(problems(part(most + 0.001), id), id).toContain('arm')
    }
  })

  it('is green up to 80 %, amber up to 100 % and red above', () => {
    const at = (share: number) => checkPart(part(share * 5 - 0.925), 'ur5e').level
    expect([0.3, 0.8, 0.801, 1, 1.001].map(at)).toEqual(['green', 'green', 'amber', 'amber', 'red'])
  })

  it('explains it in plain words', () => {
    expect(checkPart(part(6), 'ur5e').text).toBe('Too heavy: 6.9 kg of 5 kg, including the gripper')
    expect(checkPart(part(3.5), 'ur5e').text).toBe('Close to the limit: 4.4 kg of 5 kg, including the gripper')
    expect(checkPart(part(1), 'ur5e').text).toBe('Within the payload: 1.9 kg of 5 kg, including the gripper')
  })

  it('never rounds a load onto or over the limit it is compared with', () => {
    expect(kg(5.04, 5)).toBe('5.04 kg')
    expect(kg(4.96, 5)).toBe('4.96 kg')
    expect(kg(5.0004, 5)).toBe('5.0004 kg')
    expect(kg(5, 5)).toBe('5 kg')
    expect(kg(0.02)).toBe('0.02 kg')
  })

  it('respects what the gripper itself can hold and how far it opens', () => {
    // 6 kg is no problem for the UR10e, but it is for the 2F-85.
    expect(problems(part(6), 'ur10e')).toEqual(['grip-weight'])
    expect(problems(part(5), 'ur10e')).toEqual([])
    expect(problems(part(1, [0.2, 0.084, 0.1]), 'ur10e')).toEqual([])
    expect(problems(part(1, [0.2, 0.085, 0.1]), 'ur10e')).toEqual(['grip-width'])
    expect(problems(part(1, [0.05, 0.4, 0.1]), 'ur10e')).toEqual([])
    expect(problems(part(1), 'ur10e', false)).toEqual(['no-gripper'])
  })

  it('names every reason when there are several', () => {
    const check = checkPart(presets.crate, 'ur5e')
    expect(check.ok).toBe(false)
    expect(check.problems.map((p) => p.what)).toEqual(['arm', 'grip-weight', 'grip-width'])
  })
})

describe('parts', () => {
  it('knows its preset until size or weight change', () => {
    for (const make of makes) {
      const { size, weight } = presets[make]
      expect(presetOf({ size, weight, make })).toBe(make)
      expect(presetOf({ size, weight: weight + 0.1, make })).toBeNull()
      expect(presetOf({ size: [size[0], size[1], 0.05], weight, make })).toBeNull()
    }
  })

  it('gives the steel block the weight of solid steel', () => {
    const { size, weight } = presets.metal
    expect(size[0] * size[1] * size[2] * 7850).toBeCloseTo(weight, 1)
  })

  const base: Cell = {
    name: 'Parts',
    robot: { model: 'ur5e', gripper: true, closed: false, joints: models.ur5e.ready.slice(), x: 0, y: 0, turn: 0 },
    items: [{ ...newItem('box', [], 1, 0), weight: 4.5, make: 'metal' }],
    task: null,
  }
  const read = (change: (cell: any) => void) => {
    const data = JSON.parse(writeCell(base))
    change(data)
    return readCell(JSON.stringify(data))
  }

  it('keeps weight and looks in a file', () => {
    const r = read(() => {})
    expect(r.ok && r.cell).toEqual({ ...base, job: { moves: [] } })
  })
  it('reads files from before parts had a weight', () => {
    const r = read((c) => {
      delete c.items[0].weight
      delete c.items[0].make
      delete c.task
    })
    expect(r.ok && weightOf(r.cell.items[0])).toBe(0.5)
  })
  it.each([[-1], [0], ['heavy'], [1e9]])('refuses the weight %s with a clear message', (weight) => {
    const r = read((c) => (c.items[0].weight = weight))
    expect(!r.ok && r.message).toMatch(/^Object 1 \(box\): weight is /)
  })
  it('leaves out a task that does not match the cell', () => {
    const r = read((c) => (c.task = { part: 'box-9', to: 'table-1', x: 0, y: 0 }))
    expect(r.ok && r.cell.task).toBeNull()
  })

  it('lowers what stood on the MiR250 when its height was still given as 352 mm', () => {
    const r = read((c) => {
      const at = { x: 1, y: 0, turn: 0 }
      c.items = [
        { id: 'mir-1', kind: 'mir', ...at, z: 0, size: [0.8, 0.58, 0.352] },
        { id: 'pallet-1', kind: 'pallet', ...at, z: 0.352, size: [1.2, 0.8, 0.144] },
        { id: 'box-1', kind: 'box', ...at, z: 0.496, size: [0.2, 0.08, 0.12] },
      ]
    })
    expect(kinds.mir.size[2]).toBe(0.303)
    expect(r.ok && r.cell.items.map((i) => i.z)).toEqual([0, 0.303, 0.447])
  })
})
