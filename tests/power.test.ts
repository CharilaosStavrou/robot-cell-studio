/** The battery of a humanoid over a shift, against sums that can be done by hand. No robot moves here, only seconds. */
import { describe, expect, it } from 'vitest'
import type { Marks } from '../src/cell/acts.ts'
import { chargeSeconds, dutyOf, usualPower } from '../src/cell/power.ts'
import type { Power } from '../src/cell/power.ts'
import { batteryAt, bottleneckOf, dutyUse, outcomeOf, shareOf, simulate } from '../src/cell/production.ts'
import type { Run, Span, Timing } from '../src/cell/production.ts'
import { humanoidSpecs } from '../src/robots/humanoidCatalog.ts'
import type { HumanoidId } from '../src/robots/humanoids.ts'

const HOUR = 3600
const SHIFT = 8 * HOUR
/** A box takes 30 s. It is taken at 5 s, clear of the belt at 8 s and down at 20 s. */
const act: Marks = { seconds: 30, taken: 5, lifted: 6, clear: 8, placing: 18, put: 20, gone: 22, crosses: false }
/** Boxes come faster than they are taken, the first after 10 s. The station is 5 s away. */
const line = (robot: HumanoidId, power: Partial<Power> = {}, more: Partial<Timing> = {}): Timing => ({
  source: { kind: 'belt', interval: 1, travel: 10, step: 1 }, machine: null, sink: { kind: 'belt', step: 1 }, mobile: null, act: () => act,
  duty: dutyOf(robot, { way: 'swap', low: 0.2, swap: 120, charge: 2, count: 9, ...power }, { there: 5, back: 5 }), ...more,
})
/** Every second belongs to exactly one thing. */
function whole(spans: Span[], seconds: number) {
  let at = 0
  for (const s of spans) {
    expect(s.start).toBeCloseTo(at, 6)
    expect(s.seconds).toBeGreaterThan(0)
    at += s.seconds
  }
  expect(at).toBeCloseTo(seconds, 6)
}
const go = (t: Timing, seconds = SHIFT) => {
  const run = simulate(t, seconds)
  whole(run.arm, seconds)
  return { run, result: outcomeOf(run), use: dutyUse(run)! }
}
/** No box is in the hands while it is on its way to the station, there, or on its way back. */
function neverWithABox(run: Run) {
  for (const s of run.stops) for (const [n, at] of run.first.entries()) expect(at + act.seconds <= s.go + 1e-6 || at >= s.back - 1e-6, `box ${n}`).toBe(true)
}

describe('the numbers of the makers', () => {
  it('are one duration for each robot, and the charger of the G1', () => {
    expect([humanoidSpecs.apollo, humanoidSpecs.g1].map((s) => `${s.battery.value} ${s.battery.unit}`)).toEqual(['4 h', '2 h'])
    // 9 Ah at 5 A: at least 1.8 h, whatever the user sets. Apptronik says nothing about it.
    expect(chargeSeconds('g1', { ...usualPower, charge: 0.5 })).toBeCloseTo(1.8 * HOUR, 6)
    expect(chargeSeconds('g1', { ...usualPower, charge: 3 })).toBeCloseTo(3 * HOUR, 6)
    expect(chargeSeconds('apollo', { ...usualPower, charge: 0.5 })).toBeCloseTo(0.5 * HOUR, 6)
  })
})

describe('8 hours, full at the start, a swap at 20 %, enough batteries', () => {
  it('is two swaps for Apollo', () => {
    // 80 % of 4 h are 11520 s. The box that begins at 10 + 383 × 30 = 11500 s is finished first, at 11530 s.
    // 5 s there, 120 s, 5 s back: it goes on at 11660 s with a battery that is full since 11655 s.
    // The next one is low at 11655 + 11520 = 23175 s, and the box of 23150 s is finished at 23180 s.
    const { run, result, use } = go(line('apollo'))
    expect(run.stops.map((s) => [s.go, s.there, s.begin, s.end, s.back])).toEqual([[11530, 11535, 11535, 11655, 11660], [23180, 23185, 23185, 23305, 23310]])
    expect(use.stops).toBe(2)
    expect(use.lost).toBeCloseTo(2 * 130, 6)
    // 384 boxes, 384 boxes, and (28800 - 23310 - 20) / 30 + 1 = 183 more.
    expect(result.parts).toBe(384 + 384 + 183)
    neverWithABox(run)
  })
  it('is four swaps for the G1', () => {
    // 80 % of 2 h are 5760 s: it goes at 5770 s, and then every 192 × 30 + 130 = 5890 s.
    const { run, result, use } = go(line('g1'))
    expect(run.stops.map((s) => s.go)).toEqual([5770, 11660, 17550, 23440])
    expect(use.stops).toBe(4)
    // After the last stop it goes on at 23570 s: (28800 - 23570 - 20) / 30 + 1 = 174 more.
    expect(result.parts).toBe(4 * 192 + 174)
    neverWithABox(run)
  })
  it('goes down evenly, whatever the robot does', () => {
    const { run } = go(line('apollo'))
    // One hour is a quarter of 4 h. At 11535 s it has 1 - 11535 / 14400 left, and after the swap it is full.
    expect(batteryAt(run, 0)).toBe(1)
    expect(batteryAt(run, HOUR)).toBeCloseTo(0.75, 9)
    expect(batteryAt(run, 11535)).toBeCloseTo(1 - 11535 / 14400, 9)
    expect(batteryAt(run, 11600)).toBeCloseTo(1 - 11535 / 14400, 9)
    expect(batteryAt(run, 11655)).toBe(1)
    // The same when it only stands there, because no box comes.
    const idle = go(line('apollo', {}, { source: { kind: 'belt', interval: 3600, travel: 10, step: 1 } }))
    expect(batteryAt(idle.run, HOUR)).toBeCloseTo(0.75, 9)
  })
  it('adds up: working, waiting and lost to the battery are the whole shift', () => {
    const { run, result, use } = go(line('g1'))
    const { working, waiting, blocked, battery } = result.arm
    expect(working + waiting + blocked + battery).toBeCloseTo(1, 9)
    expect(battery * SHIFT).toBeCloseTo(use.lost, 6)
    expect(shareOf(run.arm, SHIFT, 'swap') * SHIFT).toBeCloseTo(4 * 120, 6)
    expect(shareOf(run.arm, SHIFT, 'toStation', 'fromStation') * SHIFT).toBeCloseTo(4 * 10, 6)
  })
})

describe('when it goes', () => {
  it('goes at once when the battery gets low while it waits for a box', () => {
    // A box every 20 minutes. At 11520 s it has nothing in its hands.
    const { run } = go(line('apollo', {}, { source: { kind: 'belt', interval: 1200, travel: 10, step: 1 } }))
    expect(run.stops[0].go).toBeCloseTo(11520, 6)
  })
  it('goes earlier with a higher level', () => {
    expect(go(line('apollo', { low: 0.5 })).run.stops[0].go).toBe(7210) // half of 4 h, and the box of 7180 to 7210 s
  })
  it('waits at the station until a spare battery is charged', () => {
    // One spare. The first battery comes out with 1 - 5775 / 7200 left and is in the charger from 5895 s on.
    const { run, use } = go(line('g1', { count: 2, charge: 3 }))
    const [a, b] = run.stops
    expect(a.begin).toBe(a.there)
    const ready = a.end + (5775 / 7200) * 3 * HOUR
    expect(b.there).toBeLessThan(ready)
    expect(b.begin).toBeCloseTo(ready, 6)
    expect(use.waited).toBeGreaterThanOrEqual(b.begin - b.there - 1e-6)
    expect(shareOf(run.arm, SHIFT, 'spare') * SHIFT).toBeCloseTo(use.waited, 6)
  })
  it('with one battery only, waits for its own', () => {
    // It is taken out at 5775 s, charges for 5775 / 7200 of 2 h, which is 5775 s, and is put in again.
    const { run } = go(line('g1', { count: 1 }))
    const [a] = run.stops
    expect([a.there, a.end]).toEqual([5775, expect.closeTo(5775 + 5775 + 120, 6)])
  })
  it('stands and charges instead', () => {
    // From 1 - 5775 / 7200 to full at 2 h for all of it: 5775 s. No time to swap.
    const { run, use } = go(line('g1', { way: 'charge' }))
    const [a] = run.stops
    expect([a.begin, a.end]).toEqual([5775, expect.closeTo(11550, 6)])
    expect(batteryAt(run, (a.begin + a.end) / 2)).toBeCloseTo((1 - 5775 / 7200 + 1) / 2, 6)
    expect(shareOf(run.arm, SHIFT, 'charging') * SHIFT).toBeCloseTo(use.lost - use.walked, 6)
    // Half of the time it charges, so it makes about half of the boxes.
    expect(use.lost / SHIFT).toBeGreaterThan(0.35)
  })
  it('stops for good without a station, with no box in its hands', () => {
    const { run, result, use } = go(line('apollo', {}, { duty: dutyOf('apollo', usualPower, null) }))
    expect(use.stopped).toBe(11530)
    expect(result.parts).toBe(384)
    expect(run.stops).toEqual([])
    expect(shareOf(run.arm, SHIFT, 'empty') * SHIFT).toBeCloseTo(SHIFT - 11530, 6)
    expect(batteryAt(run, SHIFT)).toBeCloseTo(1 - 11530 / 14400, 9)
  })
  it('says when the battery would be empty on the way', () => {
    const far = dutyOf('g1', { ...usualPower, low: 0.05 }, { there: 900, back: 900 })
    expect(go(line('g1', {}, { duty: far })).use.flat).toBeCloseTo(2 * HOUR, 6)
    expect(go(line('g1')).use.flat).toBe(null)
  })
  it('starts with the walk to the boxes', () => {
    const { run } = go(line('apollo', {}, { lead: 14 }))
    expect(run.arm[0]).toMatchObject({ start: 0, seconds: 14, why: 'come' })
    expect(run.first[0]).toBe(14)
  })
})

describe('what holds the line up', () => {
  it('says what a quicker battery stop would bring', () => {
    // 192 boxes in 5890 s. With 117 s for a stop instead of 130 s it is 5877 s.
    const swaps = bottleneckOf(line('g1'))
    expect(swaps.who).toBe('arm')
    expect(swaps.others.find((o) => o.who === 'battery')!.gain).toBeCloseTo((192 * 3600) / 5877 - (192 * 3600) / 5890, 1)
    // It counts for much more when the robot stands and charges for half of the time.
    expect(bottleneckOf(line('g1', { way: 'charge' })).others.find((o) => o.who === 'battery')!.gain).toBeGreaterThan(2)
  })
  it('does not mention a battery where there is none', () => {
    const { duty: _, ...arm } = line('g1')
    const neck = bottleneckOf(arm)
    expect([neck, ...neck.others].map((o) => o.who)).not.toContain('battery')
    expect(dutyUse(simulate(arm, HOUR))).toBe(null)
  })
})
