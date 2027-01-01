/** Breakdowns against sums that can be done by hand. Where the sum needs a breakdown at one certain moment, the clock is told when. */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Kit, LineInput, Marks } from '../src/cell/acts.ts'
import { sideInput } from '../src/cell/sides.ts'
import { examples } from '../src/cell/examples.ts'
import { Wear, late, numbers, runsOn, shared, worked } from '../src/cell/faults.ts'
import type { Fault, Faults, Pause, Unit } from '../src/cell/faults.ts'
import { lineFrame, timingOf } from '../src/cell/lineFrame.ts'
import { batteryAt, outcomeOf, simulate } from '../src/cell/production.ts'
import type { Run, Span, Timing } from '../src/cell/production.ts'
import { dutyOf, usualPower } from '../src/cell/power.ts'
import type { Stored } from '../src/cell/stored.ts'
import { auditLine } from './line.ts'
import { play } from './walkline.ts'

const HOUR = 3600
/** A movement of ten seconds: takes the part at 2 s, lifts until 3 s, is clear at 4 s, lets go at 8 s. */
const ten: Marks = { seconds: 10, taken: 2, lifted: 3, clear: 4, placing: 7, put: 8, gone: 9, crosses: false }
const belt = (interval: number, travel = 10, step = 1) => ({ kind: 'belt', interval, travel, step }) as const
const line = (interval: number, more: Partial<Timing> = {}): Timing => ({ source: belt(interval), machine: null, sink: { kind: 'belt', step: 1 }, mobile: null, act: () => ten, ...more })
function whole(spans: Span[], seconds: number) {
  let at = 0
  for (const s of spans) {
    expect(s.start).toBeCloseTo(at, 6)
    expect(s.seconds).toBeGreaterThan(0)
    at += s.seconds
  }
  expect(at).toBeCloseTo(seconds, 6)
}
const check = (run: Run, t: Timing) => {
  whole(run.arm, run.seconds)
  if (t.machine) whole(run.machine, run.seconds)
  if (t.mobile) whole(run.mobile, run.seconds)
  return run
}

/** Breakdowns after exactly so many seconds of work of a unit, and seconds of repair. */
function force(plan: Partial<Record<Unit, [work: number, repair: number][]>>): { faults: Faults } {
  const faults: Faults = { seed: 1, shift: 1 }
  // Every unit has a clock of its own, and so has each of two conveyors.
  const clocks = new WeakMap<object, number>()
  const wanted = new Map<Fault, [number, number][]>()
  for (const [unit, list] of Object.entries(plan) as [Unit, [number, number][]][]) {
    const fault = (faults[unit] = { between: 8, repair: 30 })
    wanted.set(fault, list)
  }
  vi.spyOn(Wear.prototype, 'work').mockImplementation(function (this: Wear, seconds: number): Pause[] {
    const { fault } = this as unknown as { fault: Fault }
    const from = clocks.get(this) ?? 0
    clocks.set(this, from + seconds)
    return wanted.get(fault)!.filter(([at]) => at > from && at < from + seconds).map(([at, repair]) => ({ at: at - from, seconds: repair }))
  })
  return { faults }
}
afterEach(() => vi.restoreAllMocks())

describe('our own random numbers', () => {
  it('are the same on every computer', () => {
    // Written down once. They come from whole numbers only, so nobody may get others.
    const next = numbers(1, 1, 0)
    expect([next(), next(), next()].map((u) => Math.round(u * 1e9))).toMatchInlineSnapshot(`
      [
        365578089,
        349826104,
        701104699,
      ]
    `)
    const w = new Wear({ between: 8, repair: 30 }, 1, 1, 0)
    expect(w.work(40 * HOUR)).toMatchInlineSnapshot(`
      [
        {
          "at": 28980.731,
          "seconds": 1890.574,
        },
        {
          "at": 39207.555,
          "seconds": 1128.753,
        },
        {
          "at": 39459.853,
          "seconds": 301.3,
        },
        {
          "at": 56664.927,
          "seconds": 519.602,
        },
        {
          "at": 73612.63200000001,
          "seconds": 4216.429,
        },
        {
          "at": 120215.12600000002,
          "seconds": 631.207,
        },
        {
          "at": 124830.41200000001,
          "seconds": 1322.845,
        },
      ]
    `)
  })
  it('are spread evenly, and do not repeat what the neighbour has', () => {
    const next = numbers(42)
    const list = Array.from({ length: 200_000 }, next)
    const mean = list.reduce((a, b) => a + b, 0) / list.length
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.003)
    expect(Math.min(...list.slice(0, 1000))).toBeGreaterThan(0)
    for (let i = 0; i < 10; i++) expect(Math.abs(list.filter((u) => u >= i / 10 && u < (i + 1) / 10).length / list.length - 0.1)).toBeLessThan(0.004)
    const first = (...start: number[]) => numbers(...start)()
    expect(new Set([first(1, 1, 0), first(1, 2, 0), first(2, 1, 0), first(1, 1, 1), first(1, 1, 4)]).size).toBe(5)
  })
  it('give times of the average that was set, to the millisecond', () => {
    const w = new Wear({ between: 2, repair: 10 }, 7, 1, 0)
    const work = 20_000 * HOUR
    const pauses = w.work(work)
    // One every 2 h of work, and 10 min each. Ten thousand of them, so within 4 %.
    expect(Math.abs(pauses.length / 10_000 - 1)).toBeLessThan(0.04)
    const mean = pauses.reduce((sum, p) => sum + p.seconds, 0) / pauses.length
    expect(Math.abs(mean / 600 - 1)).toBeLessThan(0.04)
    for (const p of pauses.slice(0, 200)) expect(Math.abs(p.seconds * 1000 - Math.round(p.seconds * 1000))).toBeLessThan(1e-6)
    // Exponential: about 37 of 100 take longer than the average.
    expect(Math.abs(pauses.filter((p) => p.seconds > 600).length / pauses.length - Math.exp(-1))).toBeLessThan(0.02)
  })
  it('are the same when the browser has another last digit in its logarithm', () => {
    const list = () => Array.from({ length: 50 }, (_, s) => new Wear({ between: 3, repair: 45 }, s + 1, 1, 0).work(100 * HOUR))
    const wanted = list()
    const real = Math.log
    for (const k of [1 + Number.EPSILON, 1 - Number.EPSILON]) {
      vi.spyOn(Math, 'log').mockImplementation((v) => real(v) * k)
      expect(Math.log(0.3)).not.toBe(real(0.3))
      expect(list()).toEqual(wanted)
      vi.restoreAllMocks()
    }
  })
  it('do not care in how many pieces the work comes', () => {
    const [a, b] = [0, 1].map(() => new Wear({ between: 0.5, repair: 5 }, 3, 9, 1))
    const one = a.work(10_000).map((p) => p.at)
    const many: number[] = []
    for (let t = 0; t < 10_000; t += 12.5) many.push(...b.work(12.5).map((p) => t + p.at))
    expect(many).toHaveLength(one.length)
    many.forEach((at, i) => expect(at).toBeCloseTo(one[i], 6))
  })
})

describe('time with repairs in it', () => {
  const downs: [number, number][] = [[10, 15], [20, 30]]
  it('comes later by every repair in between', () => {
    expect(late(downs, 0, 8)).toBe(8)
    expect(late(downs, 0, 10)).toBe(10) // done at the very moment it breaks
    expect(late(downs, 0, 12)).toBe(17)
    expect(late(downs, 0, 16)).toBe(31) // 16 + 5 is after 20, so the second one counts too
    expect(late(downs, 12, 14)).toBe(17) // begins during a repair
    expect(late(downs, 30, 31)).toBe(31)
  })
  it('and back', () => {
    expect(worked(downs, 0, 17)).toBe(12)
    expect(worked(downs, 0, 31)).toBe(16)
    expect(worked(downs, 0, 12)).toBe(10)
    expect(shared(downs, 12, 25)).toBe(8)
  })
  it('a conveyor runs all the time but for its repairs', () => {
    vi.spyOn(Wear.prototype, 'work').mockReturnValue([{ at: 100, seconds: 50 }, { at: 200, seconds: 20 }, { at: 590, seconds: 9 }])
    // The second one after 200 s of running, which is 250 s after the start. The third would be at 660 s.
    expect(runsOn(new Wear({ between: 1, repair: 1 }, 1, 1, 2), 600)).toEqual([[100, 150], [250, 270]])
  })
})

describe('a robot that breaks down', () => {
  it('stands still with the part in its hands, and goes on where it was', () => {
    // A part every 15 s: it begins at 10, 25, 40. After 17.5 s of work, 7.5 s into the second part, it stands for 100 s.
    const t = line(15, force({ robot: [[17.5, 100]] }))
    const run = check(simulate(t, 600), t)
    expect(run.downs.arm).toEqual([[32.5, 132.5]])
    expect(run.first.slice(0, 4)).toEqual([10, 25, 135, 145])
    // Put down after 8 s of work: 0.5 s after the repair.
    expect(run.done.slice(0, 3)).toEqual([18, 133, 143])
    // It was clear of the belt before, so the third part came to the sensor in the meantime.
    expect(run.arrive[2]).toBe(40)
    expect(run.arm.slice(0, 6).map((s) => [s.why, s.start, s.seconds])).toEqual([['part', 0, 10], ['act', 10, 10], ['part', 20, 5], ['act', 25, 7.5], ['broken', 32.5, 100], ['act', 132.5, 2.5]])
    expect(outcomeOf(run).arm.down).toBeCloseTo(100 / 600, 9)
  })
  it('breaks down only while it works', () => {
    // It works 100 of every 200 s. In 4 times 4000 h that are 8000 h of work, so 4000 breakdowns. By the clock on the wall it would be twice that.
    const slow: Marks = { seconds: 100, taken: 20, lifted: 30, clear: 40, placing: 70, put: 80, gone: 90, crosses: false }
    let count = 0
    for (let seed = 1; seed <= 4; seed++) {
      const t = line(200, { act: () => slow, faults: { seed, shift: 1, robot: { between: 2, repair: 0.5 } } })
      const run = check(simulate(t, 4000 * HOUR), t)
      count += run.downs.arm.length
      // Never while it waits.
      const waits = run.arm.filter((s) => s.why === 'part' || s.why === 'place').slice(0, 2000)
      for (const s of waits) expect(shared(run.downs.arm, s.start, s.start + s.seconds)).toBe(0)
    }
    expect(Math.abs(count / 4000 - 1)).toBeLessThan(0.07)
  })
  it('loses what the hand sum says, in the long run', () => {
    // 100 s for a part, and for every 8 h of work 30 min of repair: 100 × (1 + 1/16) = 106.25 s.
    const slow: Marks = { seconds: 100, taken: 20, lifted: 30, clear: 40, placing: 70, put: 80, gone: 90, crosses: false }
    const t = line(1, { act: () => slow, faults: { seed: 2, shift: 1, robot: { between: 8, repair: 30 } } })
    const { cycle } = outcomeOf(simulate(t, 30_000 * HOUR))
    expect(Math.abs(cycle! / 106.25 - 1)).toBeLessThan(0.006)
  })
  it('is switched off meanwhile, so its battery stays as it is', () => {
    const act: Marks = { seconds: 30, taken: 5, lifted: 6, clear: 8, placing: 18, put: 20, gone: 22, crosses: false }
    const t: Timing = { source: belt(1), machine: null, sink: { kind: 'belt', step: 1 }, mobile: null, act: () => act, duty: dutyOf('apollo', usualPower, { there: 5, back: 5 }), ...force({ robot: [[3605, 1800]] }) }
    const run = check(simulate(t, 8 * HOUR), t)
    // 10 s until the first box, then 3605 s of work.
    expect(run.downs.arm).toEqual([[3615, 5415]])
    const level = 1 - 3615 / 14400
    for (const at of [3615, 4000, 5415]) expect(batteryAt(run, at)).toBeCloseTo(level, 9)
    expect(batteryAt(run, 5415 + 1440)).toBeCloseTo(level - 0.1, 9)
    // Without the repair it goes after 11520 s, when the box of 11500 s is done. Now 1800 s later.
    expect(run.stops[0].go).toBeCloseTo(11530 + 1800, 6)
  })
})

describe('the others', () => {
  const tending = (more: Partial<Timing>): Timing => ({ ...line(30), machine: { run: 60, door: 2 }, ...more })
  it('the machine stops in the middle of its work, and the robot waits for it', () => {
    // Loaded at 20 s, door until 22 s. After 32 s of work, 30 s into the cut, it stands for 50 s.
    const t = tending(force({ machine: [[32, 50]] }))
    const run = check(simulate(t, 400), t)
    expect(run.downs.machine).toEqual([[52, 102]])
    // 20 + 64 + 50: the robot takes the part out then.
    expect(run.second[0]).toBeCloseTo(134, 9)
    expect(run.machine.slice(0, 5).map((s) => [s.why, s.start, s.seconds])).toEqual([['part', 0, 20], ['closing', 20, 2], ['run', 22, 30], ['broken', 52, 50], ['run', 102, 30]])
    // The clock of the robot has nothing to do with it.
    expect(run.downs.arm).toEqual([])
  })
  it('loses what the hand sum says, in the long run', () => {
    // 82 s + 10 % for a machine that works 64 s and the two movements of 10 s: 64 × (1 + 30 / 240) + 20 = 92 s.
    const t = tending({ source: belt(1), faults: { seed: 4, shift: 1, machine: { between: 4, repair: 30 } } })
    const { cycle } = outcomeOf(simulate(t, 30_000 * HOUR))
    expect(Math.abs(cycle! / 92 - 1)).toBeLessThan(0.006)
  })
  it('boxes stand still on a conveyor that stands, and no new one gets onto it', () => {
    // It stands from 5 to 25 s. The first part needs 10 s of running, so it is there at 30 s. The second would have come at 15 s.
    const t = line(15, force({ belt: [[5, 20]] }))
    const run = check(simulate(t, 300), t)
    expect(run.downs.from[0]).toEqual([5, 25])
    expect(run.arrive[0]).toBe(30)
    expect(run.enter.slice(0, 3)).toEqual([0, 25, 40])
  })
  it('a place on the way out gets free later when that conveyor stands', () => {
    // The arm is off the belt at 19 s, and the part needs 6 s to make room. The belt stands from 21 to 51 s.
    const t = line(1, { sink: { kind: 'belt', step: 6 }, ...force({ belt: [[21, 30]] }) })
    const run = simulate(t, 300)
    expect(run.downs.to[0]).toEqual([21, 51])
    expect(run.first[1]).toBe(19 + 6 + 30)
  })
  it('the mobile robot stands on its way, in the cell and outside', () => {
    // 20 s in, 100 s outside. After 15 s of driving it stands for 7 s, and after 70 s, which is outside, for 200 s.
    const t: Timing = { source: { kind: 'mobile' }, sink: { kind: 'stack', spots: 6, change: 0 }, machine: null, mobile: { count: 1, inn: 20, out: 20, away: 100 }, act: () => ten, ...force({ mobile: [[15, 7], [70, 200]] }) }
    const run = check(simulate(t, 900), t)
    expect(run.visits[0]).toMatchObject({ come: 0, here: 27 })
    // The part is lifted at 30 s, the arm is done at 37 s. 20 s out, and 30 of the 100 s outside are done at 87 s.
    expect(run.downs.mobile).toEqual([[15, 22], [87, 287]])
    expect(run.visits[1].come).toBe(37 + 20 + 100 + 200)
  })
})

describe('the picture of a shift with breakdowns', () => {
  const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
  const { cell } = examples.find((e) => e.id === 'humanoid-or-arm')!
  const broken = (kit: Kit, faults: Faults): Kit => ({ ...kit, layout: { ...kit.layout, line: { ...kit.layout.line, faults } } })
  const input = (who: 'ur10e' | 'apollo') => sideInput(cell, who, true) as LineInput
  it('is free of collisions and jumps, and nothing of the arm moves during its repair', () => {
    const { faults } = force({ robot: [[45, 12], [47, 9]], belt: [[30, 25]] })
    const kit = broken(stored.sides![0].side.kit!, faults)
    const run = simulate(timingOf(kit), 400)
    expect(run.downs.arm).toHaveLength(2)
    auditLine(input('ur10e'), kit, run, 0, 200, 0.04)
    const [a, b] = run.downs.arm[0]
    const still = [a + 0.1, (a + b) / 2, b - 0.1].map((t) => lineFrame(kit, run, kit.layout.line, t))
    for (const f of still) {
      expect(f.joints.map((q) => q.toFixed(9))).toEqual(still[0].joints.map((q) => q.toFixed(9)))
      expect(f.held).toEqual(still[0].held)
      expect(f.repairs.find((r) => r.who === 'arm')).toMatchObject({ id: 'robot' })
    }
    expect(still[2].repairs[0].left).toBeCloseTo(0.1, 6)
  })
  it('shows a humanoid that stands with its box', () => {
    const { faults } = force({ robot: [[25, 30]] })
    const kit = broken(stored.sides![1].side.kit!, faults)
    const run = simulate(timingOf(kit), 300)
    const [[a, b]] = run.downs.arm
    const seen = play(input('apollo'), kit, run, 0, 130, 0.05)
    expect([...seen.found]).toEqual([])
    const [x, y] = [a + 0.2, b - 0.2].map((t) => lineFrame(kit, run, kit.layout.line, t))
    expect(x.carried).not.toBe(null)
    const same = (p: readonly number[], q: readonly number[]) => p.forEach((v, i) => expect(v).toBeCloseTo(q[i], 9))
    same(y.carried!.pos, x.carried!.pos)
    same(y.carried!.quat, x.carried!.quat)
    same(y.walker!.moment.q, x.walker!.moment.q)
    expect(x.repairs).toMatchObject([{ who: 'arm', id: 'apollo-1' }])
  })
  it('lets the belt and the tool stand during their own repair, and run during any other', () => {
    const { faults } = force({ belt: [[30, 25]], robot: [[12, 20]] })
    const kit = broken(stored.sides![0].side.kit!, faults)
    const run = simulate(timingOf(kit), 300)
    const ran = (t: number) => lineFrame(kit, run, kit.layout.line, t).ran
    const [[a, b]] = run.downs.from
    expect(ran(a - 1).from).toBe(a - 1)
    expect([ran(a + 1).from, ran(b - 1).from, ran(b).from]).toEqual([a, a, a])
    expect(ran(b + 5).from).toBeCloseTo(a + 5, 9)
    const [[c, d]] = run.downs.arm
    expect(ran((c + d) / 2).machine).toBe((c + d) / 2)
  })
  it('keeps the door and the cut of a machine where they were', () => {
    const tending = JSON.parse(readFileSync(new URL('../src/cell/plans/tending.json', import.meta.url), 'utf8')) as Stored
    // One second into the closing of the door, and 20 s into the cut.
    const { faults } = force({ machine: [[1, 40], [22, 60]], belt: [[20, 15]] })
    const kit = broken(tending.line!.kit, faults)
    const { line: own } = kit.layout
    const run = simulate(timingOf(kit), 400)
    const [[a], [c, d]] = run.downs.machine
    const door = (t: number) => lineFrame(kit, run, own, t).items.find((i) => i.id === own.machine)!.door!
    expect([a + 1, a + 39].map(door)).toEqual([0.5, 0.5])
    expect([c + 1, d - 1].map((t) => lineFrame(kit, run, own, t).cutting)).toEqual([20 / own.machining, 20 / own.machining])
    expect(lineFrame(kit, run, own, d + 5).cutting).toBeCloseTo(25 / own.machining, 6)
    auditLine({ ...examples.find((e) => e.id === 'tending')!.cell, robot: kit.layout.line.by ?? 'ur10e', place: kit.layout.place, line: own } as unknown as LineInput, kit, run, 0, 260, 0.06)
  })
})
