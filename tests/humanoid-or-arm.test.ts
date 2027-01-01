/**
 * The comparison of an arm and a humanoid, on the plans that come with the ninth example. That
 * these are what the planner makes today is checked in stored.test.ts. Here the numbers are worked
 * out again in other ways, and both sides are looked at in small steps.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Kit, LineInput } from '../src/cell/acts.ts'
import { compareSide } from '../src/cell/compare.ts'
import { armsPart, sideCell, sideInput } from '../src/cell/sides.ts'
import type { Doer } from '../src/cell/sides.ts'
import { STARVED, enoughFor, waitsForBoxes } from '../src/cell/enough.ts'
import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import { lineFrame, timingOf } from '../src/cell/lineFrame.ts'
import { simulate } from '../src/cell/production.ts'
import { resultOf } from '../src/cell/runLine.ts'
import { perBox, piecesOfWalk, splitOf, uses } from '../src/cell/split.ts'
import { keyOf } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'
import { bodySpots, footsteps } from '../src/humanoid/gait.ts'
import { planWalkerLine } from '../src/humanoid/line.ts'
import { strideFor } from '../src/humanoid/plan.ts'
import { TURN_SPEED } from '../src/robots/humanoidCatalog.ts'
import { auditLine } from './line.ts'
import { play } from './walkline.ts'

const { cell } = examples.find((e) => e.id === 'humanoid-or-arm')!
const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
const side = (who: Doer) => stored.sides!.find((s) => s.key === keyOf(sideInput(cell, who, true)!))!.side
const [arm, apollo] = [side('ur10e'), side('apollo')]
const kits: [Kit, Kit] = [arm.kit!, apollo.kit!]
const SHIFT = 8 * 3600
const withEvery = (kit: Kit, interval: number): Kit => ({ ...kit, layout: { ...kit.layout, line: { ...kit.layout.line, belt: { ...kit.layout.line.belt, interval } } } })

describe('both sides', () => {
  it('have only the robot that does the job in the cell, and everything else alike', () => {
    const [a, b] = kits.map((k) => k.layout.base)
    expect(a.map((i) => i.id)).toEqual(['conveyor-1', 'pallet-1'])
    expect(b.map((i) => i.id)).toEqual(['conveyor-1', 'pallet-1', 'apollo-1', 'battery-1'])
    expect(b.slice(0, 2)).toEqual(a)
    expect(sideInput(cell, 'apollo', true)!.alone).toBe(true)
    expect(armsPart(cell).items.map((i) => i.id)).toEqual(['conveyor-1', 'pallet-1'])
  })
  it('take the same boxes from the same place to the same places', () => {
    const [a, b] = kits.map((k) => k.layout)
    for (const what of ['pick', 'stack', 'piled', 'pitch', 'room'] as const) expect(a[what], what).toEqual(b[what])
    const { by: _, ...line } = b.line
    expect(a.line).toEqual({ ...line, hands: true })
  })
  it('touch nothing when they are looked at in small steps', () => {
    const [x, y] = kits.map((k) => resultOf(k).run)
    const armInput = sideInput(cell, 'ur10e', true) as LineInput
    // One pallet and its change, and the first boxes of the next one.
    auditLine(armInput, kits[0], x, 0, 175, 0.04)
    const seen = play(sideInput(cell, 'apollo', true)!, kits[1], y, 0, 420, 0.05)
    expect([...seen.found]).toEqual([])
    expect(seen.carried).toBeGreaterThan(2000)
    const [stop] = y.stops
    const there = play(sideInput(cell, 'apollo', true)!, kits[1], y, stop.go - 5, stop.back + 5, 0.05)
    expect([...there.found]).toEqual([])
    expect(there.atStation).toBeGreaterThan(2000)
  })
  it('come to these boxes, by hand', () => {
    // From the start of the belt to its end, at 0.2 m/s. After that there is always a next box.
    const travel = (1.19 + 1.4 - 0.15) / 0.2
    /** Box after box, with 60 s after every eighth one. A battery lasts 4 h, and at 20 % it goes to the station. */
    const count = (acts: { seconds: number; put: number }[], begins: number, stop?: [there: number, back: number]) => {
      let [now, pallet, full, done] = [begins, 0, 0, 0]
      for (let n = 0; ; n++) {
        const low = full + 0.8 * 4 * 3600
        // When the battery is low while the pallet is being changed, it goes at that moment. So both times overlap.
        if (stop && low <= Math.max(now, pallet)) {
          full = Math.max(now, low) + stop[0] + 120
          now = full + stop[1]
        }
        const from = Math.max(now, pallet, travel)
        const act = acts[n % 8]
        if (from + act.put > SHIFT) return done
        done++
        now = from + act.seconds
        if (n % 8 === 7) pallet = now + 60
      }
    }
    const { come, trip, acts } = kits[1].walker!
    expect(count(Object.values(kits[0].acts), 0)).toBe(resultOf(kits[0]).result.outcome.parts)
    expect(count(Object.values(acts), come!.seconds, [trip!.there.seconds, trip!.back.seconds])).toBe(resultOf(kits[1]).result.outcome.parts)
  })
})

describe('the time for one box', () => {
  const [x, y] = kits.map((k) => resultOf(k).run)
  const [a, b] = [splitOf(kits[0], x), splitOf(kits[1], y)]
  it('adds up to the whole shift', () => {
    for (const s of [a, b]) {
      expect(uses.reduce((sum, u) => sum + s.all[u], 0)).toBeCloseTo(SHIFT, 4)
      const box = perBox(s)!
      expect(box.seconds).toBeCloseTo(SHIFT / s.boxes, 9)
      expect(uses.reduce((sum, u) => sum + box.of[u], 0)).toBeCloseTo(box.seconds, 6)
    }
  })
  it('has the gripping of the data sheet for the arm, and no walking', () => {
    // 0.35 s to grip and 0.20 s to let go. One more box may have been begun.
    expect(a.all.grip).toBeGreaterThanOrEqual(a.boxes * 0.55 - 1e-3)
    expect(a.all.grip).toBeLessThanOrEqual((a.boxes + 1) * 0.55 + 1e-3)
    expect([a.all.walk, a.all.turn, a.all.lift, a.all.battery]).toEqual([0, 0, 0, 0])
    expect([b.all.move, b.all.grip]).toEqual([0, 0])
  })
  it('counts as turning what the turning speed gives for the angles of the feet', () => {
    for (const { walk } of Object.values(kits[1].walker!.acts)) {
      let [angle, before] = [0, walk.first[0].a]
      for (const s of walk.steps) [angle, before] = [angle + Math.abs(s.to.a - before), s.to.a]
      const turning = piecesOfWalk(walk).reduce((sum, p) => sum + (p.use === 'turn' ? p.to - p.from : 0), 0)
      const least = (angle * 180) / Math.PI / TURN_SPEED
      // A turn of a few degrees takes one whole step, so it can be a little more.
      expect(turning).toBeGreaterThan(least - 0.2)
      expect(turning).toBeLessThan(least + 1)
    }
  })
  it('is what is seen when somebody looks at the shift every tenth of a second', () => {
    const end = 900
    const kit = kits[1]
    const run = simulate(timingOf(kit), end)
    const s = splitOf(kit, run)
    const hands = new Set(['reach', 'grip', 'lift', 'lower', 'release', 'rise'])
    let [lifting, standing] = [0, 0]
    for (let t = 0.05; t < end; t += 0.1) {
      const f = lineFrame(kit, run, kit.layout.line, t)
      if (f.now.arm.why === 'act' && hands.has(f.walker!.stage!)) lifting += 0.1
      if (f.change !== null) standing += 0.1
    }
    expect(Math.abs(lifting - s.all.lift)).toBeLessThan(2)
    // The pallet is away from the moment the last box is down and the robot is back, so it waits all that time.
    expect(Math.abs(standing - s.all.change)).toBeLessThan(1)
  })
})

describe('the turning speed', () => {
  const turn = (who: 'apollo' | 'g1', degrees: number, speed = 0.7) => {
    const stride = strideFor(who, speed)
    const spots = bodySpots([[0, 0]], { x: 0, y: 0, a: 0 }, (degrees * Math.PI) / 180, stride)
    const { steps } = footsteps(spots, stride, 0)
    return { count: spots.length - 1, seconds: steps.at(-1)!.start - steps[0].start, each: steps[1].start - steps[0].start }
  }
  it('is the same for both robots, and for every walking speed', () => {
    for (const degrees of [45, 90, 135, 180]) {
      for (const who of ['apollo', 'g1'] as const) {
        for (const speed of [0.3, 0.5, 0.7]) expect(turn(who, degrees, speed).seconds, `${who} ${degrees}`).toBeCloseTo(degrees / 45, 9)
      }
    }
  })
  it('keeps the rhythm of each robot', () => {
    // A usual step takes Apollo 0.6 s and the G1 0.4 s.
    expect(turn('apollo', 180).each).toBeCloseTo(4 / 7, 9)
    expect(turn('g1', 180).each).toBeCloseTo(0.4, 9)
    // One step has a shortest time, so a turn of 9 degrees takes longer than 0.2 s.
    expect(turn('apollo', 9)).toMatchObject({ count: 1, seconds: expect.closeTo(0.48, 9) as number })
  })
})

describe('the conveyor', () => {
  it('has enough boxes for both in the example', () => {
    for (const kit of kits) expect(waitsForBoxes(resultOf(kit).run)).toBe(0)
  })
  it('limits only the arm when a box comes every 20 s, at 180 per hour', () => {
    const [a, b] = kits.map((k) => resultOf(withEvery(k, 20)))
    expect(waitsForBoxes(a.run)).toBeGreaterThan(STARVED)
    expect(a.result.outcome.perHour).toBeCloseTo(180, 0)
    expect(waitsForBoxes(b.run)).toBe(0)
  })
  it('gets the longest interval that is enough for both, and that changes nothing else', () => {
    const few = kits.map((k) => withEvery(k, 20))
    const every = enoughFor(few, 20)!
    const parts = (interval: number) => kits.map((k) => resultOf(withEvery(k, interval)).result.outcome.parts)
    expect(parts(every)).toEqual(parts(8))
    expect(Math.max(...kits.map((k) => waitsForBoxes(resultOf(withEvery(k, every + 1)).run)))).toBeGreaterThan(0)
    // A belt that is too slow for the arm is not enough with any interval.
    const slow = few.map((k) => ({ ...k, layout: { ...k.layout, line: { ...k.layout.line, belt: { speed: 0.05, interval: 20 } } } }))
    expect(enoughFor(slow, 20)).toBe(null)
  })
})

describe('what only the comparison knows', () => {
  it('never gets into a file or a link', () => {
    const own = sideCell(cell, 'ur10e', true)
    expect(own.line!.hands).toBe(true)
    const back = readCell(writeCell(own))
    expect(back.ok && 'hands' in back.cell.line!).toBe(false)
  })
  it('says why an arm does not take boxes from a table', () => {
    const table = { ...cell, items: cell.items.map((i) => (i.id === 'conveyor-1' ? { ...i, id: 'table-1', kind: 'table' as const, size: [1.6, 0.8, 0.75] as [number, number, number] } : i)), line: { ...cell.line!, from: 'table-1' } }
    expect(compareSide({ cell: table, robot: 'ur10e', job: 'line', mixed: true }).why).toMatch(/not from a table/)
  })
  it('a humanoid fails where the stand of the arm is in its way, and not without it', () => {
    const { alone: _, ...input } = sideInput(cell, 'apollo', true)!
    const r = planWalkerLine(input)
    expect(r.ok ? '' : r.why).toMatch(/^Place 4 of 8/)
  })
})
