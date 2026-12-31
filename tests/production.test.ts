/** The production run against sums that can be done by hand. No robot is involved here, only seconds. */
import { describe, expect, it } from 'vitest'
import { bottleneckOf, outcomeOf, shareOf, simulate } from '../src/cell/production.ts'
import type { Run, Span, Timing } from '../src/cell/production.ts'
import type { Marks } from '../src/cell/acts.ts'

/** A movement of ten seconds: takes the part at 2 s, lifts until 3 s, is clear at 4 s, lets go at 8 s. */
const ten: Marks = { seconds: 10, taken: 2, lifted: 3, clear: 4, placing: 7, put: 8, gone: 9, crosses: false }
const times = (k: number): Marks => ({ ...Object.fromEntries(Object.entries(ten).map(([n, v]) => [n, typeof v === 'number' ? v * k : v])) }) as unknown as Marks
const belt = (interval: number, travel = 10, step = 1) => ({ kind: 'belt', interval, travel, step }) as const
const out = { kind: 'belt', step: 1 } as const
const HOUR = 3600

/** Every second of everyone belongs to exactly one thing. */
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
  run.done.slice(1).forEach((d, i) => expect(d).toBeGreaterThan(run.done[i]))
}
const go = (t: Timing, seconds: number) => {
  const run = simulate(t, seconds)
  check(run, t)
  return { run, result: outcomeOf(run) }
}

describe('a conveyor feeds an arm', () => {
  const line = (interval: number): Timing => ({ source: belt(interval), machine: null, sink: out, mobile: null, act: () => ten })

  it('makes one part per interval when the arm is quicker', () => {
    // A part every 15 s, so 240 in an hour. The first arrives after 10 s and is down 8 s later: 18, 33, 48, ...
    const { run, result } = go(line(15), HOUR)
    expect(result.first).toBeCloseTo(18, 6)
    expect(result.cycle).toBeCloseTo(15, 6)
    expect(result.parts).toBe(Math.floor((HOUR - 18) / 15) + 1)
    // The arm works 10 of every 15 seconds and waits for a part in the other 5.
    expect(result.arm.working).toBeCloseTo(10 / 15, 2)
    expect(result.arm.waiting).toBeCloseTo(5 / 15, 2)
    expect(result.arm.blocked).toBe(0)
    expect(run.queue).toBe(1)
    expect(run.held).toBe(0)
  })

  it('makes one part per movement when the arm is slower, and the queue grows until the belt is full', () => {
    // A part every 4 s, but the arm needs 10 s for each: 360 in an hour. Eleven places fit on the belt.
    const { run, result } = go(line(4), HOUR)
    expect(result.cycle).toBeCloseTo(10, 6)
    expect(result.parts).toBe(Math.floor((HOUR - 18) / 10) + 1)
    expect(result.arm.working).toBeCloseTo((HOUR - 10) / HOUR, 6)
    expect(run.queue).toBe(11)
    // Six of every ten seconds a new part has to wait outside, once the belt is full.
    expect(run.held / HOUR).toBeGreaterThan(0.55)
    expect(run.held / HOUR).toBeLessThanOrEqual(0.6)
  })

  it('stops each part at the sensor, and moves the queue up one place at a time', () => {
    const { run } = go(line(4), 60)
    expect(run.enter.slice(0, 4)).toEqual([0, 4, 8, 12])
    // The arm is clear of the belt 4 s after it starts, and the next part is one second away.
    expect(run.arrive.slice(0, 4)).toEqual([10, 15, 25, 35])
    expect(run.first.slice(0, 4)).toEqual([10, 20, 30, 40])
    expect(run.clear.slice(0, 4)).toEqual([14, 24, 34, 44])
  })

  it('waits for a free place on the belt that takes parts away', () => {
    // The arm is off the outgoing belt after 9 s, and a place is free 6 s later: one part every 15 s.
    const t: Timing = { ...line(1), sink: { kind: 'belt', step: 6 } }
    const { run, result } = go(t, HOUR)
    expect(result.cycle).toBeCloseTo(15, 6)
    expect(result.arm.blocked).toBeCloseTo(5 / 15, 2)
    expect(shareOf(run.arm, HOUR, 'place')).toBeCloseTo(result.arm.blocked, 9)
  })
})

describe('machine tending', () => {
  const tending = (interval: number, run = 60, door = 2): Timing => ({
    source: belt(interval), machine: { run, door }, sink: out, mobile: null,
    act: (kind) => (kind === 'load' ? ten : times(0.8)),
  })

  it('takes machine time, two door movements and both movements of the arm per part', () => {
    // 60 + 2 + 2 + 10 + 8 = 82 s, so 8 hours give about 351 parts.
    const { result } = go(tending(30), 8 * HOUR)
    expect(result.cycle).toBeCloseTo(82, 6)
    // The first: 10 s on the belt, 10 s to load, 64 s in the machine, and 6.4 s until it is put down.
    expect(result.first).toBeCloseTo(90.4, 6)
    expect(result.parts).toBe(Math.floor((8 * HOUR - 90.4) / 82) + 1)
    expect(result.arm.working).toBeCloseTo(18 / 82, 2)
    expect(result.arm.waiting).toBeCloseTo(64 / 82, 2)
    expect(result.machine!.working).toBeCloseTo(64 / 82, 2)
    // It holds a finished part until the arm has lifted it out, 0.8 × 3 = 2.4 s, and is empty for the rest.
    expect(result.machine!.blocked).toBeCloseTo(2.4 / 82, 2)
    expect(result.machine!.waiting).toBeCloseTo((82 - 64 - 2.4) / 82, 2)
  })

  it('waits for parts when they come more slowly than that', () => {
    const { result } = go(tending(100), 8 * HOUR)
    expect(result.cycle).toBeCloseTo(100, 6)
    expect(result.perHour).toBeCloseTo(36, 0)
  })

  it('never moves the door while the arm is at work', () => {
    const { run } = go(tending(30), HOUR)
    const busy = run.arm.filter((s) => s.why === 'act')
    for (const door of run.machine.filter((s) => s.state === 'working')) {
      for (const s of busy) expect(s.start + s.seconds <= door.start + 1e-6 || s.start >= door.start + door.seconds - 1e-6).toBe(true)
    }
  })

  it('names the bottleneck by what helps most', () => {
    // Ten percent less machine and door time takes 6.4 s off 82 s.
    const slow = bottleneckOf(tending(30))
    expect(slow.who).toBe('machine')
    expect(slow.gain).toBeCloseTo(3600 / 75.6 - 3600 / 82, 1)
    expect(slow.others.find((o) => o.who === 'arm')!.gain).toBeCloseTo(3600 / 80.2 - 3600 / 82, 1)
    expect(slow.others.find((o) => o.who === 'belt')!.gain).toBeCloseTo(0, 6)
    const starved = bottleneckOf(tending(100))
    expect(starved.who).toBe('belt')
    expect(starved.gain).toBeCloseTo(4, 1)
    expect(bottleneckOf(tending(1, 1, 0.5)).who).toBe('arm')
  })
})

describe('a pallet that fills up', () => {
  it('stops the arm while the pallet is changed', () => {
    // Six parts of 10 s, then 30 s for the change: six parts in 90 s.
    const t: Timing = { source: belt(1), machine: null, sink: { kind: 'stack', spots: 6, change: 30 }, mobile: null, act: () => ten }
    const { run, result } = go(t, 10 * HOUR)
    expect(result.cycle).toBeCloseTo(15, 1)
    expect(result.arm.blocked).toBeCloseTo(30 / 90, 2)
    expect(run.changes[0]).toEqual({ start: 70, end: 100 })
    expect(run.first[6]).toBe(100)
  })
})

describe('the mobile robot in a line', () => {
  // Parts in and out on the mobile robot, four per trip, 60 s in the machine.
  const full = (away: number, crosses = true): Timing => ({
    source: { kind: 'mobile' }, sink: { kind: 'mobile' }, machine: { run: 60, door: 2 },
    mobile: { count: 4, inn: 20, out: 20, away }, act: () => ({ ...ten, crosses }),
  })

  it('brings raw parts and takes the finished ones, while the machine works on the last of them', () => {
    // At the station: three times 64 + 10 + 10 s, and once 10 + 10 s to swap at the start.
    // Away: 20 + 100 + 20 = 140 s, longer than the 64 s of the machine. So a round takes 252 + 20 + 140 s.
    const { run, result } = go(full(100), 40 * HOUR)
    expect(result.cycle).toBeCloseTo((3 * 84 + 20 + 140) / 4, 0)
    const [, a, b] = run.visits
    expect(a.go - a.here).toBeCloseTo(3 * 84 + 20, 6)
    expect(b.come - a.gone).toBeCloseTo(100, 6)
    expect(b.here - b.come).toBeCloseTo(20, 6)
    // Parts 0 to 2 leave on the first trip, part 3 on the second.
    expect(run.done[2]).toBeLessThan(run.visits[0].go)
    expect(run.done[3]).toBeGreaterThan(run.visits[1].here)
    expect(result.mobile!.away).toBeCloseTo(100 / 412, 1)
  })

  it('is not in the way when it is quick', () => {
    // Away for 20 + 10 + 20 s, while the machine needs 64 s: the arm finds it there again. Four rounds of 84 s.
    expect(go(full(10), 40 * HOUR).result.cycle).toBeCloseTo(84, 1)
  })

  it('never drives while the arm crosses its way', () => {
    const t: Timing = { ...full(5), source: belt(5), act: (kind) => ({ ...ten, crosses: kind === 'load' }) }
    const { run } = go(t, 4 * HOUR)
    const drives = run.visits.flatMap((v) => [[v.come, v.here], [v.go, v.gone]])
    expect(run.visits.length).toBeGreaterThan(5)
    for (const at of run.first) for (const [a, b] of drives) expect(at + 10 <= a + 1e-6 || at >= b - 1e-6).toBe(true)
    // And it is there whenever a part is put on it.
    for (const at of run.second) expect(run.visits.some((v) => at >= v.here - 1e-6 && at + 10 <= v.go + 1e-6)).toBe(true)
  })

  it('brings parts for a pallet without a machine', () => {
    const t: Timing = { source: { kind: 'mobile' }, sink: { kind: 'stack', spots: 6, change: 0 }, machine: null, mobile: { count: 3, inn: 20, out: 20, away: 30 }, act: () => ten }
    // Three parts of 10 s, then 70 s without any.
    expect(go(t, 40 * HOUR).result.cycle).toBeCloseTo(100 / 3, 1)
  })
})

it('runs a day in no time', () => {
  // Milliseconds that the processor has worked for this test. Other programs do not count.
  const worked = () => (process.cpuUsage().user + process.cpuUsage().system) / 1000
  const t = worked()
  simulate({ source: belt(4), machine: null, sink: out, mobile: null, act: () => ten }, 24 * HOUR)
  expect(worked() - t).toBeLessThan(500)
})
