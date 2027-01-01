/** What a humanoid refuses in production and why, a cell without a battery station, and lines with a table and a second conveyor. */
import { describe, expect, it } from 'vitest'
import type { LineInput } from '../src/cell/acts.ts'
import type { Item } from '../src/cell/items.ts'
import { timingOf } from '../src/cell/lineFrame.ts'
import { dutyUse, outcomeOf, simulate } from '../src/cell/production.ts'
import { planWalkerLine } from '../src/humanoid/line.ts'
import { cellFor, good, play, thing } from './walkline.ts'

describe('what a humanoid does not do in production', () => {
  const no = (input: LineInput) => {
    const r = planWalkerLine(input)
    return r.ok ? '' : r.why
  }
  it('says why it does not work with a CNC machine', () => {
    expect(no(cellFor('apollo', { machine: 'cnc-1' }, (i) => [...i, thing('cnc-1', 'cnc', -3, 0)]))).toMatch(/^Apollo does not load the CNC machine\. .*exact to the millimetre/)
  })
  it('says why it does not work with the MiR250', () => {
    expect(no(cellFor('g1', { from: 'mir-1' }, (i) => [...i, thing('mir-1', 'mir', -3, 0)]))).toMatch(/^G1 EDU does not work with the MiR250 in production\./)
    expect(no(cellFor('g1', { to: 'mir-1' }, (i) => [...i, thing('mir-1', 'mir', -3, 0)]))).toMatch(/both on the move/)
  })
  it('says when there is no humanoid', () => {
    expect(no(cellFor('apollo', {}, (i) => i.filter((o) => o.kind !== 'apollo')))).toMatch(/There is no humanoid in this cell/)
  })
  it('says at once when the box is too heavy or the wrong size, or the pile too high', () => {
    expect(no(cellFor('g1', { part: { make: 'large', size: [0.4, 0.3, 0.25], weight: 5 } }))).toMatch(/The part weighs 5 kg\. .* lifts up to 3 kg/)
    expect(no(cellFor('apollo', { part: { make: 'metal', size: [0.12, 0.08, 0.06], weight: 4.5 } }))).toMatch(/Apollo cannot hold the part/)
    // The fifth layer begins at 144 + 4 x 250 mm. The four below it are possible.
    const high = planWalkerLine(cellFor('g1', { stack: { columns: 2, rows: 2, layers: 5 } }))
    expect(high).toMatchObject({ ok: false, cause: 'height', place: 16 })
    expect(!high.ok && high.why).toMatch(/^Layer 5 on Pallet 1 begins 1144 mm above the floor/)
  })
  it('names what stands in the way to the station', () => {
    const r = planWalkerLine(cellFor('g1', { stack: { columns: 2, rows: 1, layers: 1 } }, (i) => [...i, thing('table-9', 'table', 7.3, 2.6, 90)]))
    expect(r).toMatchObject({ ok: false, cause: 'way', blocker: 'battery-1' })
  })
})

describe('without a battery station', () => {
  const input = cellFor('apollo', { stack: { columns: 2, rows: 1, layers: 1 } }, (i) => i.filter((o) => o.kind !== 'battery').map((o): Item => (o.kind === 'pallet' ? { ...o, size: [1.2, 0.8, 0.144] } : o)))
  it('stops when the battery is low, and gets a place for a station that works', () => {
    const kit = good(input)
    const run = simulate(timingOf(kit), 8 * 3600)
    const use = dutyUse(run)!
    expect(use.stopped).toBeGreaterThanOrEqual(0.8 * 4 * 3600)
    expect(use.stopped).toBeLessThan(0.8 * 4 * 3600 + 60)
    expect(run.done.filter((d) => d > use.stopped!)).toEqual([])
    const offer = kit.walker!.offer!
    expect(offer).toMatchObject({ id: 'battery-1', kind: 'battery' })
    const better = good({ ...input, items: [...input.items, offer] })
    expect(better.walker!.trip).not.toBe(null)
    expect(dutyUse(simulate(timingOf(better), 8 * 3600))!.stops).toBe(2)
  })
})

describe('from a table and onto a conveyor', () => {
  const input = cellFor('apollo', { from: 'table-1', to: 'conveyor-1' }, (i) => [...i.filter((o) => o.kind !== 'pallet'), thing('table-1', 'table', 5.6, 0.2, 90)].map((o): Item => (o.id === 'conveyor-1' ? { ...o, x: 3, y: 2.9 } : o)))
  it('takes the box from an edge, a new one stands there afterwards, and the last one has gone on', () => {
    const kit = good(input)
    expect(Object.keys(kit.walker!.acts)).toEqual(['move 0'])
    const run = simulate(timingOf(kit), 600)
    const seen = play(input, kit, run, 0, 120, 0.05)
    expect([...seen.found]).toEqual([])
    expect(outcomeOf(run).parts).toBeGreaterThan(9)
    // The next one comes as soon as the place is free, or when it is due.
    run.enter.slice(1, 5).forEach((e, n) => expect(e).toBeCloseTo(Math.max(run.enter[n] + input.line.belt.interval, run.clear[n]), 6))
  })
})
