/** Production in the three examples: real movements, checked frame by frame, and the sums behind the results. */
import { beforeAll, describe, expect, it } from 'vitest'
import { actOf, planLine } from '../src/cell/acts.ts'
import type { Kit, LineInput } from '../src/cell/acts.ts'
import { examples } from '../src/cell/examples.ts'
import { DOOR_SECONDS, guessLine, lineProblem } from '../src/cell/line.ts'
import type { Line } from '../src/cell/line.ts'
import { lineFrame, timingOf } from '../src/cell/lineFrame.ts'
import { neckText, percents } from '../src/cell/lineWords.ts'
import { bottleneckOf, outcomeOf, simulate } from '../src/cell/production.ts'
import type { Outcome, Run } from '../src/cell/production.ts'
import { runLine, withWhat } from '../src/cell/runLine.ts'
import type { LineMessage } from '../src/cell/runLine.ts'
import { mirOf, nodesOf } from '../src/cell/route.ts'
import { catalog } from '../src/robots/catalog.ts'
import { models } from '../src/robots/models.ts'
import { auditLine, goodLine } from './line.ts'

const HOUR = 3600
const inputOf = (id: string, change: Partial<Line> = {}): LineInput => {
  const { robot, items, route, line } = examples.find((e) => e.id === id)!.cell
  return { robot: robot.model, gripper: robot.gripper, joints: robot.joints, place: { x: robot.x, y: robot.y, turn: robot.turn }, items, route, line: { ...line!, ...change } }
}

/** Plans an example once for all of its tests. */
function shared(id: string) {
  const s = {} as { input: LineInput; kit: Kit; run: Run; result: Outcome }
  beforeAll(() => {
    s.input = inputOf(id)
    s.kit = goodLine(s.input)
    s.run = simulate(timingOf(s.kit), s.input.line.hours * HOUR)
    s.result = outcomeOf(s.run)
  }, 60000)
  return s
}
const sum = (o: object) => Object.values(o).reduce((a: number, b) => a + (b as number), 0)

describe('machine tending', () => {
  const s = shared('tending')

  it('has the cycle that adding up the steps gives', () => {
    const { line } = s.input
    // One part needs: load, door shut, machining, door open, unload. Then the next one is loaded.
    const by_hand = actOf(s.kit, 'load', 5).seconds + DOOR_SECONDS + line.machining + DOOR_SECONDS + actOf(s.kit, 'unload', 5).seconds
    expect(s.result.cycle).toBeCloseTo(by_hand, 3)
    // A shift: the first part, and then one more in every cycle.
    expect(s.result.parts).toBe(1 + Math.floor((8 * HOUR - s.result.first!) / by_hand))
    // The machine works for its door and its cutting.
    expect(s.result.machine!.working).toBeCloseTo((line.machining + 2 * DOOR_SECONDS) / by_hand, 2)
    for (const shares of [s.result.arm, s.result.machine!]) expect(sum(shares)).toBeCloseTo(1, 6)
  })
  it('names the machine as the bottleneck, with the right numbers', () => {
    const t = timingOf(s.kit)
    const neck = bottleneckOf(t)
    expect(neck.who).toBe('machine')
    const cycle = s.result.cycle!
    expect(neck.gain).toBeCloseTo(HOUR / (cycle - 0.1 * (s.input.line.machining + 2 * DOOR_SECONDS)) - HOUR / cycle, 1)
  })
  it('never collides, never skips and never lets the arm near a moving door', () => {
    const seen = auditLine(s.input, s.kit, s.run, 0, 165)
    expect(seen.raw).toBeGreaterThan(0)
    expect(seen.finished).toBeGreaterThan(0)
    expect(seen.doors).toBeGreaterThan(300)
    expect(seen.carried).toBeGreaterThan(100)
  }, 60000)
  it('shows the same rules hours later, with a full conveyor', () => {
    const seen = auditLine(s.input, s.kit, s.run, 7 * HOUR, 7 * HOUR + 80)
    expect(seen.finished).toBeGreaterThan(0)
    expect(lineFrame(s.kit, s.run, s.input.line, 7 * HOUR).queue).toBeGreaterThan(5)
  }, 60000)
  it('takes every part from the conveyor through the machine to the other conveyor, in the hands of the arm', () => {
    // Follow part 1 through all of its frames.
    const places: string[] = []
    for (let t = 60; t < 260; t += 0.1) {
      const f = lineFrame(s.kit, s.run, s.input.line, t)
      const p = f.items.find((i) => i.id === 'part-1')
      const where = !p ? 'out' : f.held?.id === p.id ? `arm ${p.stage}` : f.inside?.id === p.id ? `machine ${p.stage}` : `belt ${p.stage}`
      if (places.at(-1) !== where) places.push(where)
    }
    expect(places.slice(places.indexOf('belt raw'))).toEqual(['belt raw', 'arm raw', 'machine raw', 'machine finished', 'arm finished', 'belt finished', 'out'])
  })
  it('waits for a slower conveyor', () => {
    const line = { ...s.input.line, belt: { speed: 0.2, interval: 120 } }
    const out = outcomeOf(simulate(timingOf(s.kit, line), 8 * HOUR))
    expect(out.cycle).toBeCloseTo(120, 1) // the very first part takes a little less
    expect(bottleneckOf(timingOf(s.kit, line)).who).toBe('belt')
  })
  it('compares before and after, and sees the bottleneck move to the conveyor', () => {
    const heard: LineMessage[] = []
    const what = { key: 'machining', value: 30 } as const
    runLine({ input: s.input, what }, (m) => heard.push(m))
    const [before, after] = ['result', 'after'].map((k) => heard.find((m) => m.kind === k)) as [LineMessage & { kind: 'result' }, LineMessage & { kind: 'after' }]
    // 15 s less would be 57 s per part, but a new one comes only every 60 s.
    expect(before.result.outcome.cycle! - 15).toBeLessThan(60)
    expect(after.result.outcome.cycle).toBeCloseTo(60, 1)
    expect([before.result.neck.who, after.result.neck.who]).toEqual(['machine', 'belt'])
    expect(after.result.line).toEqual(withWhat(s.input.line, what))
    expect(before.result.line.machining).toBe(45)
    expect(heard.at(-1)!.kind).toBe('done')
    const [text] = neckText(before.result, 'UR10e')
    expect(text).toMatch(/^The machine is the bottleneck: it needs 49\u00a0s for each part with its door, the arm \d+\u00a0s, and a finished part leaves every \d+\u00a0s\.$/)
  })
  it('plans a quicker arm anew, and never above the speed in the data sheet', () => {
    const quick = goodLine(inputOf('tending', { pace: 0.8 }))
    expect(actOf(quick, 'load', 3).seconds).toBeLessThan(actOf(s.kit, 'load', 3).seconds - 0.5)
    // Measured on the movement itself, in steps of a hundredth of a second.
    for (const [kit, pace] of [[quick, 0.8], [s.kit, 0.5]] as const) {
      const top = models.ur10e.joints.map(() => 0)
      for (let t = 0, before: number[] | null = null; t < 90; t += 0.01) {
        const { joints } = lineFrame(kit, simulateOnce(kit), kit.layout.line, t)
        if (before) joints.forEach((q, j) => (top[j] = Math.max(top[j], Math.abs(q - before![j]) / 0.01)))
        before = joints
      }
      const limit = catalog.ur10e.speeds.value.map((v) => (v * Math.PI) / 180)
      top.forEach((v, j) => expect(v).toBeLessThanOrEqual(limit[j] * pace * 1.01))
    }
  }, 60000)
})
const runs = new Map<Kit, Run>()
const simulateOnce = (kit: Kit) => {
  if (!runs.has(kit)) runs.set(kit, simulate(timingOf(kit), 300))
  return runs.get(kit)!
}

describe('conveyor to pallet', () => {
  const s = shared('conveyor-pallet')

  it('fills a pallet, waits for the next one, and adds up', () => {
    const { change, stack } = s.input.line
    const spots = stack.columns * stack.rows * stack.layers
    const moves = Array.from({ length: spots }, (_, n) => actOf(s.kit, 'move', n).seconds)
    // The queue never runs dry, so one pallet takes all its movements and the change.
    const by_hand = ((sum(moves) as number) + change) / spots
    expect(s.result.cycle).toBeCloseTo(by_hand, 1)
    expect(s.result.arm.blocked).toBeCloseTo(change / (by_hand * spots), 2)
    expect(s.run.queue).toBeGreaterThan(5)
    expect(s.run.held).toBeGreaterThan(0)
  })
  it('never collides while the first pallet fills up and is changed', () => {
    const seen = auditLine(s.input, s.kit, s.run, 0, 290, 0.08)
    expect(seen.carried).toBeGreaterThan(1000)
  }, 90000)
  it('shows no pallet while it is being changed', () => {
    const { start, end } = s.run.changes[0]
    const pallet = (t: number) => lineFrame(s.kit, s.run, s.input.line, t).items.some((i) => i.id === 'pallet-1')
    expect([start - 0.1, start + 0.1, end - 0.1, end + 0.1].map(pallet)).toEqual([true, false, false, true])
  })
})

describe('full line with the mobile robot', () => {
  const s = shared('full-line')

  it('adds up for one trip', () => {
    const { line } = s.input
    const { count, away } = line.trip
    const { inn, out } = s.kit.layout.mobile!
    // At the station the arm loads and unloads for every part but the last, whose machining goes on while the robot is away.
    const act = (kind: 'load' | 'unload', n: number) => actOf(s.kit, kind, n).seconds
    const machine = line.machining + 2 * DOOR_SECONDS
    const n0 = 10 * count
    const stands = act('unload', n0 - 1) + Array.from({ length: count }, (_, i) => act('load', n0 + i)).reduce((a, b) => a + b, 0)
      + Array.from({ length: count - 1 }, (_, i) => machine + act('unload', n0 + i)).reduce((a, b) => a + b, 0)
    const trip = out.seconds + away + inn.seconds
    expect(trip).toBeGreaterThan(machine)
    expect(s.result.cycle! / ((stands + trip) / count)).toBeCloseTo(1, 2)
  })
  it('never collides over two trips, and parts come and go only with the MiR250', () => {
    const seen = auditLine(s.input, s.kit, s.run, 0, 560, 0.1)
    expect(seen.finished).toBeGreaterThan(0)
    let before = lineFrame(s.kit, s.run, s.input.line, 0)
    for (let t = 0.2; t < 560; t += 0.2) {
      const f = lineFrame(s.kit, s.run, s.input.line, t)
      const mir = mirOf(f.items)
      const [now, was] = [f, before].map((o) => o.items.filter((i) => i.id.startsWith('part-')).map((i) => i.id))
      // New or gone parts only in the moment in which the robot itself comes or goes.
      if (now.some((id) => !was.includes(id)) || was.some((id) => !now.includes(id))) expect(Boolean(mir)).not.toBe(Boolean(mirOf(before.items)))
      before = f
    }
  }, 90000)
  it('moves the arm over the MiR250 only while that stands still', () => {
    const [station] = nodesOf(mirOf(s.input.items)!, s.input.route!).filter((n) => n.stop)
    for (let t = 0; t < 560; t += 0.2) {
      const f = lineFrame(s.kit, s.run, s.input.line, t)
      if (f.now.arm.why !== 'act') continue
      const mir = mirOf(f.items)!
      expect(Math.hypot(mir.x - station.x, mir.y - station.y)).toBeLessThan(1e-6)
    }
  })
  it('gives shares that add up to everything', () => {
    for (const shares of [s.result.arm, s.result.machine!, s.result.mobile!]) {
      expect(sum(shares)).toBeCloseTo(1, 6)
      expect(sum(percents(shares))).toBe(100)
    }
    expect(s.result.mobile!.away).toBeGreaterThan(0.05)
  })
})

describe('what does not work is said', () => {
  it('needs a source, a destination and a station', () => {
    const { items, line, route } = inputOf('full-line')
    expect(lineProblem(line, items)?.why).toMatch(/needs a path/)
    expect(lineProblem({ ...line, machine: null }, items, route)?.why).toMatch(/Without a machine/)
    expect(lineProblem({ ...line, from: 'gone' }, items, route)?.why).toMatch(/Choose where the parts come from/)
    const belt = inputOf('tending')
    expect(lineProblem({ ...belt.line, to: 'conveyor-1' }, belt.items)?.why).toMatch(/Add a second conveyor/)
  })
  it('uses the payload check of the rest of the app', () => {
    const input = inputOf('conveyor-pallet', { part: { make: 'metal', size: [0.12, 0.08, 0.06], weight: 14 } })
    const r = planLine(input)
    expect(!r.ok && r.cause).toBe('load')
  })
  it('offers a free waiting pose when the arm stands in the way of the door', () => {
    const input = { ...inputOf('tending'), joints: models.ur10e.ready.slice() }
    const r = planLine(input)
    if (r.ok) throw new Error('should not work')
    expect(r.why).toMatch(/In the pose where the arm waits/)
    const second = planLine({ ...input, joints: r.joints! })
    expect(second.ok).toBe(true)
  }, 60000)
  it('sets up what stands in the cell by itself', () => {
    const { items, place, route } = inputOf('tending')
    expect(guessLine(items, place, route)).toMatchObject({ machine: 'cnc-1' })
    const l = guessLine(items, place)!
    expect(new Set([l.from, l.to])).toEqual(new Set(['conveyor-1', 'conveyor-2']))
    expect(guessLine(items.filter((i) => i.kind === 'cnc'), place)).toBe(null)
    const full = inputOf('full-line')
    expect(guessLine(full.items, full.place, full.route)).toMatchObject({ from: 'mir-1', machine: 'cnc-1', to: 'mir-1' })
  })
})
