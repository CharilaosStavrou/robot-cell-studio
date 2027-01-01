/** Breakdowns and OEE on screen, drawn as text, and what a file may say about them. */
import { readFileSync } from 'node:fs'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { LineInput } from '../src/cell/acts.ts'
import { sideCell, sideInput } from '../src/cell/sides.ts'
import type { Side } from '../src/cell/compare.ts'
import type { Doer } from '../src/cell/sides.ts'
import { examples } from '../src/cell/examples.ts'
import type { Faults } from '../src/cell/faults.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import { linkFor, readLink } from '../src/cell/share.ts'
import { keyOf, lineInputOf, movesKeyOf } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'
import { keyFor, useCompare } from '../src/state/compare.ts'
import { worked } from '../src/state/worked.ts'
import { prepare } from '../src/state/shifts.ts'
import { lossText } from '../src/ui/Oee.tsx'
import { sumUp } from '../src/cell/losses.ts'

vi.mock('../src/scene/ComparePair.tsx', () => ({ ComparePair: () => null, lengthOf: () => 28800 }))
const { default: Compare } = await import('../src/ui/Compare.tsx')
const { cell } = examples.find((e) => e.id === 'humanoid-or-arm')!
const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
const side = (who: Doer): Side => ({ ...stored.sides!.find((s) => s.key === keyOf(sideInput(cell, who, true)!))!.side, cell: sideCell(cell, who, true) })
const sides = [side('ur10e'), side('apollo')]
const daily: Faults = { seed: 1, shift: 2, robot: { between: 8, repair: 30 } }

let spy: ReturnType<typeof vi.spyOn>
beforeAll(() => {
  vi.stubGlobal('window', { innerWidth: 1440 })
  spy = vi.spyOn(React, 'useSyncExternalStore').mockImplementation(((_: unknown, look: () => unknown) => {
    const value = look()
    if (!Object.is(value, look())) throw new Error('This value is another one at every look')
    return value
  }) as typeof React.useSyncExternalStore)
})
afterAll(() => {
  spy.mockRestore()
  vi.unstubAllGlobals()
})
const show = (faults?: Faults) => {
  useCompare.setState({ cell, job: 'line', pair: ['ur10e', 'apollo'], sides: Object.fromEntries(sides.map((s) => [keyFor(s.robot, true), s])), every: null, faults, time: 0 })
  return renderToStaticMarkup(createElement(Compare)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
}

describe('the comparison', () => {
  it('shows the OEE of both, and that the higher one is not the better robot', () => {
    const text = show()
    expect(text).toContain('Apollo has the higher OEE, 85.9% against 57.6%, and still puts down fewer boxes: 515 against 1,629. OEE compares a robot with its own best, not with another robot.')
    // Every row of the bar of the UR10e, in minutes: 480 = 203 + 0.2 + 0.1 + 277.
    expect(text).toMatch(/Planned 480 min Pallet changes − 203 min Waiting − 0\.2 min Start and end − 0\.1 min Good boxes 277 min/)
    expect(text).toContain('The biggest loss is the change of the pallet: 203 min of 480 min.')
    expect(text).toContain('Breakdowns. None are set.')
  })
  it('waits for the average, and then says that it is one', () => {
    expect(show(daily)).toContain('Running 200 shifts with breakdowns for both')
    for (const s of sides) prepare(worked(s.kit!, null, daily).kit)
    const text = show(daily)
    expect(text).toMatch(/In 8 h, on average over 200 shifts with breakdowns, the UR10e puts down 1,5\d\d boxes and Apollo 4[89]\d, which is 19\d\.\d and 6[01]\.\d per hour, mainly because Apollo walks there and back for each box\./)
    expect(text).toMatch(/Lost to breakdowns 1[5-9] min in a shift, on average 2[1-6] min/)
    expect(text).toContain('Shift 2 of 200')
    expect(text).not.toContain('None are set')
    // Another shift in the pictures is no other average.
    const other = show({ ...daily, shift: 9 })
    expect(other).toContain('Shift 9 of 200')
    expect(other.match(/puts down 1,5\d\d/)![0]).toBe(text.match(/puts down 1,5\d\d/)![0])
  })
  it('names the biggest loss in one sentence', () => {
    const times = (lost: Partial<Record<'down' | 'change' | 'battery' | 'wait', number>>, scrap = 0) => sumUp({ planned: 28800, boxes: 100, ideal: 100, lost: { down: 0, change: 0, battery: 0, wait: 0, rest: 0, scrap: 0, ...lost } }, scrap)
    expect(lossText(times({ down: 18000 }))).toBe('The biggest loss is breakdowns: 300 min of 480 min.')
    expect(lossText(times({ wait: 17000, down: 1200 }))).toMatch(/^The biggest loss is waiting: 283 min of 480 min\. It waits for something to take/)
    expect(lossText(times({ change: 18800 }, 0.5), 'parts')).toBe('The biggest loss is the change of the pallet: 313 min of 480 min.')
  })
})

describe('files and links', () => {
  const broken = { ...cell, line: { ...cell.line!, faults: { seed: 77, shift: 12, robot: { between: 20, repair: 45 }, belt: { between: 100, repair: 5 } }, scrap: 0.03 } }
  const read = (change: (line: any) => void) => {
    const data = JSON.parse(writeCell(broken))
    change(data.line)
    const r = readCell(JSON.stringify(data))
    if (!r.ok) throw new Error(r.message)
    return r.cell.line!
  }
  it('keep breakdowns, the seed, the shift and the scrap', async () => {
    expect(read(() => {})).toEqual(broken.line)
    const back = await readLink(new URL((await linkFor(broken, 'https://example.com/'))!).hash)
    expect(back.ok && back.cell.line).toEqual(broken.line)
  })
  it('put a wrong number right, as with every other number of the line', () => {
    expect(read((l) => (l.faults = { seed: 1e12, shift: -4, robot: { between: 0, repair: 1e9 } })).faults).toEqual({ seed: 999999, shift: 1, robot: { between: 0.1, repair: 1440 } })
    expect(read((l) => (l.faults = { seed: 2.4, shift: 900, machine: { between: 'often', repair: null } })).faults).toEqual({ seed: 2, shift: 200, machine: { between: 8, repair: 30 } })
    expect(read((l) => (l.scrap = 7)).scrap).toBe(0.95)
    expect(read((l) => (l.scrap = 'much'))).not.toHaveProperty('scrap')
    expect(read((l) => (l.scrap = -1))).not.toHaveProperty('scrap')
  })
  it('take no unit that there is not, and nothing that is no setting', () => {
    for (const odd of ['yes', 5, null, [], {}, { seed: 4, shift: 2 }, { robot: 'yes' }, { arm: { between: 5, repair: 5 } }]) expect(read((l) => (l.faults = odd)), JSON.stringify(odd)).not.toHaveProperty('faults')
    expect(Object.keys(read((l) => (l.faults = { robot: { between: 5, repair: 5, extra: 1 }, __proto__: null, other: {} })).faults!)).toEqual(['seed', 'shift', 'robot'])
  })
  it('of older versions have no word about any of this', () => {
    for (const { cell: own } of examples) {
      const r = readCell(writeCell(own))
      if (r.ok && r.cell.line) expect(Object.keys(r.cell.line).filter((k) => k === 'faults' || k === 'scrap')).toEqual([])
    }
  })
})

describe('movements are found by what they depend on', () => {
  const input = lineInputOf(examples.find((e) => e.id === 'tending')!.cell)!
  const change = (patch: Partial<LineInput['line']>): LineInput => ({ ...input, line: { ...input.line, ...patch } })
  const same: Partial<LineInput['line']>[] = [
    { faults: daily }, { scrap: 0.1 }, { hours: 3 }, { machining: 12 }, { change: 5 }, { belt: { speed: 0.5, interval: 9 } }, { battery: { start: 0.5, low: 0.3, full: 0.8 } }, { trip: { ...input.line.trip, away: 7 } },
  ]
  it('so a cell with other times or breakdowns still finds them', () => {
    for (const patch of same) expect(movesKeyOf(change(patch)), JSON.stringify(patch)).toBe(movesKeyOf(input))
    for (const patch of [{ pace: 0.6 }, { to: 'x' }, { part: { ...input.line.part, weight: 1 } }, { stack: { columns: 1, rows: 1, layers: 1 } }, { trip: { ...input.line.trip, count: 2 } }, { by: 'humanoid' as const }]) expect(movesKeyOf(change(patch)), JSON.stringify(patch)).not.toBe(movesKeyOf(input))
  })
  it('because a planner that has never seen the line makes the same ones', async () => {
    const fresh = async (own: LineInput) => {
      vi.resetModules()
      const r = (await import('../src/cell/acts.ts')).planLine(own)
      if (!r.ok) throw new Error(r.why)
      return JSON.stringify([r.kit.acts, r.kit.moves, { ...r.kit.layout, line: null }])
    }
    const wanted = await fresh(input)
    expect(await fresh(change(Object.assign({}, ...same)))).toBe(wanted)
  })
})
