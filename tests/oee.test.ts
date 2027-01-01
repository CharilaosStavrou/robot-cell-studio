/** OEE and many shifts, against sums by hand. The check values are those of the brief for the ninth example. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Kit } from '../src/cell/acts.ts'
import type { Faults } from '../src/cell/faults.ts'
import { timingOf } from '../src/cell/lineFrame.ts'
import { idealOf, leanOf, manyShifts, middle } from '../src/cell/many.ts'
import { losses, sumUp, timesOf } from '../src/cell/losses.ts'
import { biggestLoss, oeeOf } from '../src/cell/oee.ts'
import type { Times } from '../src/cell/losses.ts'
import { simulate } from '../src/cell/production.ts'
import { resultOf } from '../src/cell/runLine.ts'
import { uses } from '../src/cell/split.ts'
import type { Stored } from '../src/cell/stored.ts'

const SHIFT = 8 * 3600
const file = (id: string) => JSON.parse(readFileSync(new URL(`../src/cell/plans/${id}.json`, import.meta.url), 'utf8')) as Stored
const [arm, apollo] = file('humanoid-or-arm').sides!.map((s) => s.side.kit!)
const withLine = (kit: Kit, more: Partial<Kit['layout']['line']>): Kit => ({ ...kit, layout: { ...kit.layout, line: { ...kit.layout.line, ...more } } })
const daily: Faults = { seed: 1, shift: 1, robot: { between: 8, repair: 30 } }
const all = (t: Times) => t.good + losses.reduce((sum, l) => sum + t.lost[l], 0)

describe('OEE of a shift', () => {
  it('sorts every second into good boxes or one loss', () => {
    // 480 min: 30 of repair, 60 of pallets, 20 of battery, 50 of waiting. 150 boxes of 2 min, and every tenth is no good.
    const t = sumUp({ planned: 480, boxes: 150, ideal: 2, lost: { down: 30, change: 60, battery: 20, wait: 50, rest: 0, scrap: 0 } }, 0.1)
    expect(t.lost).toEqual({ down: 30, change: 60, battery: 20, wait: 50, rest: 20, scrap: 30 })
    expect(t.good).toBe(270)
    const { availability, performance, quality, oee } = oeeOf(t)
    expect(availability).toBeCloseTo(370 / 480, 12)
    expect(performance).toBeCloseTo(300 / 370, 12)
    expect(quality).toBeCloseTo(0.9, 12)
    expect(oee).toBeCloseTo(270 / 480, 12)
    expect(availability * performance * quality).toBeCloseTo(oee, 12)
    expect(biggestLoss(t)).toBe('change')
  })
  it('is 57.6 % for the UR10e and 85.9 % for Apollo in the ninth example', () => {
    // UR10e: 1,629 boxes of 81.53 / 8 = 10.19 s are 16,601 s of 28,800. Apollo: 515 of 384.5 / 8 = 48.06 s are 24,752 s.
    const own = (kit: Kit) => Object.values(kit.walker?.acts ?? kit.acts).reduce((sum, a) => sum + a.seconds, 0) / 8
    for (const [kit, boxes, want] of [[arm, 1629, 57.6], [apollo, 515, 85.9]] as const) {
      const times = timesOf(resultOf(kit).run, idealOf(kit))
      expect(times.boxes).toBe(boxes)
      expect(times.ideal).toBeCloseTo(own(kit), 9)
      const { oee } = oeeOf(times)
      expect(oee).toBeCloseTo((boxes * own(kit)) / SHIFT, 9)
      expect(Math.round(oee * 1000) / 10).toBe(want)
      expect(all(times)).toBeCloseTo(SHIFT, 6)
    }
    // Of the UR10e: 203 changes of 60 s. Of Apollo: 64, without the 96 s that pass at the station, and two stops of 139.8 s.
    expect(timesOf(resultOf(arm).run, 10).lost.change).toBeCloseTo(203 * 60, 6)
    expect(timesOf(resultOf(apollo).run, 10).lost).toMatchObject({ change: expect.closeTo(64 * 60 - 96.3, 0) as number, battery: expect.closeTo(2 * (9.91 + 120 + 9.91), 0) as number })
  })
  it('counts waiting as a loss of performance, and as a breakdown while the other one is broken', () => {
    const tending = file('tending').line!.kit
    const kit = withLine(tending, { faults: { seed: 5, shift: 2, machine: { between: 1, repair: 20 } } })
    const run = simulate(timingOf(kit), SHIFT)
    expect(run.downs.machine.length).toBeGreaterThan(1)
    const times = timesOf(run, idealOf(kit))
    // The robot itself never breaks down here. It waits for the machine, and a part of that is the repair.
    expect(run.downs.arm).toEqual([])
    const repairs = run.downs.machine.reduce((sum, [a, b]) => sum + Math.min(b, SHIFT) - a, 0)
    expect(times.lost.down).toBeGreaterThan(repairs * 0.8)
    expect(times.lost.down).toBeLessThanOrEqual(repairs + 1e-6)
    expect(times.lost.wait).toBeGreaterThan(0)
    expect(all(times)).toBeCloseTo(SHIFT, 6)
  })
})

describe('many shifts', () => {
  it('leave out the lowest and the highest tenth for the range', () => {
    expect(middle([5, 1, 9, 3, 7, 2, 8, 4, 10, 6])).toEqual([2, 9])
    const list = Array.from({ length: 200 }, (_, i) => i + 1)
    const [low, high] = middle(list)
    expect([low, high]).toEqual([21, 180])
    expect(list.filter((v) => v >= low && v <= high)).toHaveLength(160)
  })
  it('need only the seconds, not the movements', () => {
    const lean = leanOf(withLine(apollo, { faults: daily }))
    expect(JSON.stringify(lean).length).toBeLessThan(40_000)
    const copy = JSON.parse(JSON.stringify(lean)) as typeof lean
    expect(manyShifts(copy, 5)).toEqual(manyShifts(lean, 5))
  })
  it('are all alike without breakdowns, and like the one that is played', () => {
    const many = manyShifts(leanOf(arm), 3)
    expect(many).toMatchObject({ boxes: 1629, low: 1629, high: 1629, calm: 1 })
    expect(many.times).toEqual(timesOf(resultOf(arm).run, idealOf(arm)))
  })
  it('have the played one among them', () => {
    const kit = withLine(arm, { faults: { ...daily, shift: 7 } })
    const many = manyShifts(leanOf(kit), 10)
    expect(many.shifts[6].boxes).toBe(resultOf(kit).result.outcome.parts)
    expect(new Set(many.shifts.map((s) => s.boxes)).size).toBeGreaterThan(2)
  })
  it('come to the check values with a breakdown every 8 h of work and 30 min of repair', () => {
    // By hand, for 8 boxes: the work, a sixteenth of it for repairs, and 60 s for the pallet.
    // UR10e: 81.53 × 17/16 + 60 = 146.6 s, so 28,788 / 146.6 × 8 = 1,571. Apollo loses 24.8 min in the same way: 489.
    // Repairs that go on after the end of the shift cost less, so it is a little more.
    const shifts = 2500
    for (const [kit, boxes, oee, calm, hand] of [[arm, 1573, 55.7, 0.55, 1571], [apollo, 490, 81.7, 0.4, 489]] as const) {
      const many = manyShifts(leanOf(withLine(kit, { faults: daily })), shifts)
      expect(Math.abs(many.boxes / boxes - 1)).toBeLessThan(0.006)
      expect(Math.abs(many.boxes / hand - 1)).toBeLessThan(0.01)
      expect(Math.abs(oeeOf(many.times).oee * 100 - oee)).toBeLessThan(0.5)
      expect(Math.abs(many.calm - calm)).toBeLessThan(0.04)
      // No breakdown at all: e to the minus of work over 8 h.
      const work = many.shifts.length && Object.values(kit.walker?.acts ?? kit.acts).reduce((sum, a) => sum + a.seconds, 0)
      const inShift = (resultOf(kit).result.outcome.parts / 8) * work
      expect(Math.abs(many.calm - Math.exp(-inShift / SHIFT))).toBeLessThan(0.03)
      expect(all(many.times)).toBeCloseTo(SHIFT, 4)
      expect(uses.reduce((sum, u) => sum + many.split.all[u], 0)).toBeCloseTo(SHIFT, 4)
      expect(many.split.all.down).toBeCloseTo(many.times.lost.down, 6)
    }
  })
  it('take scrap evenly from every shift', () => {
    const many = manyShifts(leanOf(withLine(arm, { scrap: 0.02 })), 1)
    expect(oeeOf(many.times).quality).toBeCloseTo(0.98, 12)
    expect(many.times.lost.scrap).toBeCloseTo(0.02 * 1629 * idealOf(arm), 6)
    expect(many.boxes).toBe(1629)
  })
})
