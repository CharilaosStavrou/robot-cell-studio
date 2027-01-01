/** A humanoid in production gets the same answer on every computer, and what a file says about it is checked. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LineInput } from '../src/cell/acts.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { linkFor, readLink } from '../src/cell/share.ts'
import { usualPower } from '../src/cell/power.ts'
import { keyOf, lineInputOf } from '../src/cell/stored.ts'
import { difference, otherMaths, restore } from './other-maths.ts'
import { cellFor, thing } from './walkline.ts'

afterEach(restore)
/** The planner as after a fresh start of the app. */
async function fresh() {
  vi.resetModules()
  const { planWalkerLine } = await import('../src/humanoid/line.ts')
  return (input: LineInput) => planWalkerLine(input)
}
const small = { stack: { columns: 2, rows: 1, layers: 1 } }
const cases: [string, LineInput][] = [
  ['Apollo, with a station', cellFor('apollo', small)],
  ['the G1, which gets a place for a station', cellFor('g1', small, (i) => i.filter((o) => o.kind !== 'battery'))],
  ['the G1, whose pile gets too high', cellFor('g1', { stack: { columns: 2, rows: 2, layers: 6 } })],
]

describe('the same answer everywhere', () => {
  it.each(cases)('%s: with other last digits', async (_, input) => {
    const wanted = (await fresh())(input)
    otherMaths(1)
    const got = (await fresh())(input)
    restore()
    expect(difference(wanted, got)).toBeNull()
  })
  it('without a clock and without chance, and whatever was planned before', async () => {
    const plan = await fresh()
    const no = () => {
      throw new Error('The planning looked at a clock or at chance')
    }
    const spies = [vi.spyOn(performance, 'now'), vi.spyOn(Date, 'now'), vi.spyOn(Math, 'random')].map((s) => s.mockImplementation(no))
    let first: string, again: string
    try {
      first = JSON.stringify(plan(cases[1][1]))
      plan(cellFor('g1', { ...small, part: { make: 'large', size: [0.35, 0.3, 0.2], weight: 2 } }))
      again = JSON.stringify(plan(cases[1][1]))
    } finally {
      spies.forEach((s) => s.mockRestore())
    }
    expect(again).toBe(first)
  })
  it('plans no walk again when only times or batteries change', async () => {
    const plan = await fresh()
    const input = cases[0][1]
    const a = plan(input)
    const b = plan({ ...input, line: { ...input.line, hours: 4, change: 30, belt: { speed: 0.3, interval: 50 }, power: { ...usualPower, way: 'charge' } } })
    if (!a.ok || !b.ok) throw new Error('This can be planned')
    expect(b.kit.walker).toBe(a.kit.walker)
    expect(b.kit.layout.line.hours).toBe(4)
  })
})

describe('files and links', () => {
  const { items, line, robot, gripper, joints, place } = cellFor('apollo')
  const base: Cell = { name: 'Line', robot: { model: robot, gripper, closed: false, joints, ...place }, items, task: null, job: { moves: [] }, line: { ...line, power: { way: 'charge', low: 0.3, swap: 90, charge: 3, count: 4 } } }
  const read = (change: (c: any) => void) => {
    const data = JSON.parse(writeCell(base))
    change(data)
    const r = readCell(JSON.stringify(data))
    if (!r.ok) throw new Error(r.message)
    return r
  }
  it('keep who does it, the battery and the station', async () => {
    expect(read(() => {}).cell).toEqual(base)
    const link = await linkFor(base, 'https://example.com/')
    const back = await readLink(new URL(link!).hash)
    expect(back.ok && back.cell).toEqual(base)
  })
  it('put a wrong number of the battery right, as with every other number of the line', () => {
    const power = (v: unknown) => read((c) => (c.line.power = v)).cell.line!.power
    expect(power({ way: 'magic', low: -3, swap: 1e9, charge: 'long', count: 2.7 })).toEqual({ way: 'swap', low: 0.05, swap: 3600, charge: usualPower.charge, count: 3 })
    expect(power({ way: 'charge', low: 9, swap: 0, charge: 99, count: 1e6 })).toEqual({ way: 'charge', low: 0.8, swap: 5, charge: 12, count: 10 })
    expect(power({})).toEqual(usualPower)
    for (const odd of ['full', 7, null, [1, 2]]) expect(power(odd)).toBeUndefined()
    expect(power({ low: null, count: '4' })).toEqual(usualPower)
  })
  it('take nobody but the humanoid instead of the arm', () => {
    for (const odd of ['arm', 'robot', 1, null, {}]) expect(read((c) => (c.line.by = odd)).cell.line).not.toHaveProperty('by')
  })
  it('keep the first battery station of several, and its size is ours', () => {
    const r = read((c) => c.items.push({ ...thing('battery-7', 'battery', -4, -4), size: [9, 9, 9] }))
    expect(r.dropped).toBe(1)
    expect(r.cell.items.filter((i) => i.kind === 'battery').map((i) => i.id)).toEqual(['battery-1'])
    expect(read((c) => (c.items.find((i: { kind: string }) => i.kind === 'battery').size = [9, 9, 9])).cell.items.find((i) => i.kind === 'battery')!.size).toEqual([0.6, 0.45, 1.05])
  })
  it('of older versions are the arm, and their fingerprint has no word about any of this', () => {
    const { by: _, power: __, ...arm } = base.line!
    const old = read((c) => (c.line = arm)).cell
    expect(old.line).toEqual(arm)
    expect(Object.keys(lineInputOf(old)!.line)).not.toContain('power')
    expect(keyOf(lineInputOf(old)!)).not.toBe(keyOf(lineInputOf(base)!))
  })
})
