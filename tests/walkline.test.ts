/**
 * A humanoid in production, played in small steps and measured again apart from the planner: the
 * walks with a box, the walks to the battery station, and the shift against sums done by hand.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import type { Kit } from '../src/cell/acts.ts'
import { powerOf } from '../src/cell/line.ts'
import { lineFrame, timingOf } from '../src/cell/lineFrame.ts'
import { dutyUse, outcomeOf, shareOf, simulate } from '../src/cell/production.ts'
import type { Run } from '../src/cell/production.ts'
import { resultOf } from '../src/cell/runLine.ts'
import { cellFor, good, play } from './walkline.ts'

describe.each(['apollo', 'g1'] as const)('%s, from a conveyor to a pallet', (who) => {
  const input = cellFor(who)
  const HOUR = 3600
  let kit: Kit
  let run: Run
  beforeAll(() => {
    kit = good(input)
    run = simulate(timingOf(kit), 8 * HOUR)
  })

  it('plans each place on the pallet once, and every walk begins and ends where it waits', () => {
    const { acts } = kit.walker!
    expect(Object.keys(acts)).toEqual(Array.from({ length: 8 }, (_, i) => `move ${i}`))
    const spot = (p: { first: { x: number; y: number }[]; steps: { foot: number; to: { x: number; y: number } }[] }, end: boolean) => {
      const feet = [0, 1].map((side) => (end ? p.steps.findLast((s) => s.foot === side)?.to : null) ?? p.first[side])
      return [(feet[0].x + feet[1].x) / 2, (feet[0].y + feet[1].y) / 2]
    }
    const [x, y] = spot(acts['move 0'].walk, false)
    const same = ([a, b]: number[]) => expect(Math.hypot(a - x, b - y)).toBeLessThan(1e-6)
    for (const { walk } of Object.values(acts)) [false, true].forEach((end) => same(spot(walk, end)))
    const { come, trip } = kit.walker!
    same(spot(come!, true))
    same(spot(trip!.there, false))
    same(spot(trip!.back, true))
    console.log(`${who}: ${Object.values(acts).map((a) => a.seconds.toFixed(1)).join(', ')} s for the 8 places, ${trip!.there.seconds.toFixed(1)} s to the station and ${trip!.back.seconds.toFixed(1)} s back`)
  })

  it('touches nothing while it fills a pallet, and puts its feet down firmly', () => {
    const end = run.changes[0].end
    const seen = play(input, kit, run, 0, end + 2, 0.05)
    console.log(`${who}: ${seen.frames} moments, slide ${(seen.slide * 1000).toFixed(2)} mm`)
    expect([...seen.found]).toEqual([])
    expect(seen.carried).toBeGreaterThan(1000)
    expect(seen.slide).toBeLessThan(0.001)
    expect(seen.sink).toBeLessThan(0.0002)
  })

  it('walks to the station and back without touching anything, in steps of 20 ms', () => {
    const [stop] = run.stops
    const seen = play(input, kit, run, stop.go - 2, stop.there + 3, 0.02)
    const back = play(input, kit, run, stop.end - 3, stop.back + 2, 0.02)
    expect([...seen.found, ...back.found]).toEqual([])
    expect(seen.atStation).toBeGreaterThan(100)
    expect(back.atStation).toBeGreaterThan(100)
    expect(Math.max(seen.slide, back.slide)).toBeLessThan(0.001)
  })

  it('leaves every box where it belongs', () => {
    const last = run.first[7] + kit.walker!.acts['move 7'].put + 0.5
    const f = lineFrame(kit, run, input.line, last)
    const on = f.items.filter((i) => i.id.startsWith('part-') && Number(i.id.slice(5)) < 8)
    const pallet = input.items.find((i) => i.id === 'pallet-1')!
    expect(on).toHaveLength(8)
    const heights = on.map((i) => Math.round((i.z - pallet.size[2]) * 1000)).sort((a, b) => a - b)
    expect(heights).toEqual([0, 0, 0, 0, 250, 250, 250, 250])
    for (const i of on) expect([Math.abs(i.x - pallet.x) <= 0.4, Math.abs(i.y - pallet.y) <= 0.25]).toEqual([true, true])
  })

  it('makes the shift that comes out by hand', () => {
    const { line } = input
    const acts = Object.values(kit.walker!.acts)
    const { there, back } = kit.walker!.trip!
    const duty = dutyUse(run)!
    const { swap, low } = powerOf(line)
    // Go through the shift with a pencil: box after box, a pallet change after every eighth, and a stop when the battery is low.
    const life = (who === 'apollo' ? 4 : 2) * HOUR
    let [time, full, boxes, stops] = [kit.walker!.come!.seconds, 0, 0, 0]
    let palletAt = 0
    const travel = (kit.layout.pick!.x + 1.4 - 0.15) / line.belt.speed
    for (;;) {
      const ready = Math.max(time, travel + boxes * line.belt.interval, palletAt)
      if (full + life * (1 - low) <= ready) {
        const go = Math.max(time, full + life * (1 - low))
        if (go >= 8 * HOUR) break
        full = go + there.seconds + swap
        time = full + back.seconds
        stops++
        continue
      }
      const act = acts[boxes % 8]
      if (ready + act.put > 8 * HOUR) break
      boxes++
      time = ready + act.seconds
      if (boxes % 8 === 0) palletAt = time + line.change
    }
    console.log(`${who}: ${boxes} boxes, ${stops} stops by hand; ${outcomeOf(run).parts} and ${duty.stops} in the app`)
    expect(outcomeOf(run).parts).toBe(boxes)
    expect(duty.stops).toBe(stops)
    expect(stops).toBe(who === 'apollo' ? 2 : 4)
    expect(shareOf(run.arm, 8 * HOUR, 'swap') * 8 * HOUR).toBeCloseTo(stops * swap, 3)
  })
  it('names itself as the bottleneck, and says what a quicker battery stop would bring', () => {
    const { result } = resultOf(kit)
    expect(result.neck.who).toBe('arm')
    expect(result.duty!.stops).toBe(who === 'apollo' ? 2 : 4)
    expect(result.battery).toBe(null)
  })
})
