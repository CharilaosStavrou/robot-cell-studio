/** The battery of the MiR250 and docking to a VL-marker, against the official values and sums done by hand. */
import { describe, expect, it } from 'vitest'
import { CHARGE_RATE, STAND_RATE, driveRate, tripUse, usualBattery } from '../src/cell/battery.ts'
import { DOCK, aimOf, isMarker, markersOf } from '../src/cell/dock.ts'
import { motionsBetween } from '../src/cell/drive.ts'
import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import { itemsOverlap } from '../src/cell/check.ts'
import { kinds } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import { batteryAt, batteryOf, bottleneckOf, outcomeOf, simulate } from '../src/cell/production.ts'
import type { Battery, Timing } from '../src/cell/production.ts'
import type { Marks } from '../src/cell/acts.ts'
import { mirOf, nodesOf } from '../src/cell/route.ts'
import type { Point } from '../src/cell/route.ts'
import { planTask } from '../src/cell/shift.ts'
import { mirSpecs } from '../src/robots/catalog.ts'

const HOUR = 3600
const mir: Item = { id: 'mir-1', kind: 'mir', x: 0, y: 0, z: 0, turn: 0, size: [...kinds.mir.size] }

describe('the battery', () => {
  it('uses the values from the page of MiR, with the source', () => {
    const { runFull, runEmpty, standby, charging } = mirSpecs
    expect([runFull, runEmpty, standby, charging].map((s) => `${s.value} ${s.unit}`)).toEqual(['13 h', '17.5 h', '22 h', '16 min'])
    for (const s of [runFull, runEmpty, standby, charging]) expect(s.source).toContain('mobile-industrial-robots.com')
  })

  it('is empty after 13 h with full payload, 17.5 h without, and 22 h standing', () => {
    expect(driveRate(250) * 13 * HOUR).toBeCloseTo(1, 9)
    expect(driveRate(0) * 17.5 * HOUR).toBeCloseTo(1, 9)
    expect(STAND_RATE * 22 * HOUR).toBeCloseTo(1, 9)
    expect(driveRate(125)).toBeCloseTo((driveRate(0) + driveRate(250)) / 2, 12)
    expect(tripUse(1300, 0, 250)).toBeCloseTo(1300 / (13 * HOUR), 9)
  })

  it('charges as MiR says: ten minutes are worth 2 h 40 min with full payload', () => {
    expect((CHARGE_RATE * 600) / driveRate(250) / 60).toBeCloseTo(160, 6)
  })

  const ten: Marks = { seconds: 10, taken: 2, lifted: 3, clear: 4, placing: 7, put: 8, gone: 9, crosses: false }
  /** Easy numbers: 1% per second under way, nothing while standing, 10% per second at the charger. */
  const easy = (change: Partial<Battery> = {}): Battery => ({ start: 1, low: 0.2, full: 0.9, inn: 0.01, out: 0.01, away: 0.01, stand: 0, charge: 0.1, ...change })
  const line = (battery?: Battery): Timing => ({ source: { kind: 'mobile' }, machine: null, sink: { kind: 'belt', step: 1 }, mobile: { count: 1, inn: 5, out: 5, away: 10, battery }, act: () => ten })

  it('goes down by hand-countable steps, and charges when it is low', () => {
    const run = simulate(line(easy()), 600)
    // It starts outside, drives in for 5 s: 95%. Then 5 s out and 10 s away: 80%.
    expect(batteryAt(run, 5)).toBeCloseTo(0.95, 6)
    const [first] = run.charges
    // 20% per round. After the fourth round it is at 15%, below 20%, and charges 75% in 7.5 s.
    expect(batteryAt(run, first.start)).toBeCloseTo(0.2 - 0.0, 1)
    expect(first.end - first.start).toBeCloseTo((0.9 - batteryAt(run, first.start)) / 0.1, 6)
    expect(batteryAt(run, first.end)).toBeCloseTo(0.9, 6)
    const span = run.mobile.find((s) => s.why === 'charging')!
    expect([span.start, span.seconds]).toEqual([expect.closeTo(first.start, 6), expect.closeTo(first.end - first.start, 6)])
    // Every second of the robot still belongs to one thing.
    expect(run.mobile.reduce((t, s) => t + s.seconds, 0)).toBeCloseTo(600, 6)
  })

  it('costs parts, because nothing arrives while it charges', () => {
    const [without, quick, slow] = [line(), line(easy()), line(easy({ charge: 0.005 }))].map((t) => outcomeOf(simulate(t, HOUR)).parts)
    expect(quick).toBeLessThan(without)
    expect(slow).toBeLessThan(quick)
    // The name of the bottleneck does not change with a charge now and then.
    expect(bottleneckOf(line(easy()))).toEqual(bottleneckOf(line()))
  })

  it('says when the battery would be empty', () => {
    const use = batteryOf(simulate(line(easy({ away: 0.2, low: 0.05 })), 600))!
    expect(use.flat).not.toBe(null)
    expect(use.lowest).toBe(0)
    expect(batteryOf(simulate(line(easy()), 600))!.flat).toBe(null)
    expect(batteryOf(simulate(line(), 600))).toBe(null)
  })
})

describe('docking to a VL-marker', () => {
  const at = (id: string, x: number, y: number, marker?: true): Point => ({ id, x, y, ...(marker && { stop: { kind: 'load', seconds: 5, marker } }) })

  it('makes the difference between finding the part and missing it', () => {
    const carton = { size: [0.06, 0.06, 0.06] as [number, number, number] }
    const [free, docked] = [aimOf(carton, false), aimOf(carton, true)]
    // 85 mm open fingers around 60 mm leave 12.5 mm on each side.
    expect(free.room).toBeCloseTo(12.5, 6)
    // 85 mm off, and 4° at 400 mm from the middle: 28 mm more. Docked: 3 mm and 0.5°, which is 3.5 mm.
    expect(free.off).toBeCloseTo(85 + 27.9, 1)
    expect(docked.off).toBeCloseTo(3 + 3.49, 1)
    expect([free.ok, docked.ok]).toEqual([false, true])
    // A wide part leaves too little room even then.
    expect(aimOf({ size: [0.08, 0.08, 0.06] }, true).ok).toBe(false)
  })

  it('drives the last half metre slowly', () => {
    const go = (marker?: true) => motionsBetween([at('start', 0, 0), at('a', 4, 0, marker)], 0, 1, 0).motions
    const time = (m: ReturnType<typeof go>) => m.reduce((t, x) => t + x.seconds, 0)
    const extra = time(go(true)) - time(go())
    expect(extra).toBeGreaterThan(DOCK.length / DOCK.speed - 1)
    expect(extra).toBeLessThan(DOCK.length / DOCK.speed + 2)
    const { poses, dt } = go(true).at(-1)! as { poses: { x: number }[]; dt: number }
    poses.slice(1).forEach((q, i) => {
      if (poses[i].x > 4 - DOCK.length + 0.02) expect((q.x - poses[i].x) / dt).toBeLessThan(DOCK.speed * 1.1)
    })
  })

  it('puts the marker beside the robot, off its way', () => {
    // It drives on straight, so the marker is at the side.
    const [m] = markersOf([at('start', 0, 0), at('a', 3, 0, true), at('b', 6, 0)], mir)
    expect(Math.abs(m.y)).toBeGreaterThan(mir.size[1] / 2 + 0.1)
    expect(m.x).toBeCloseTo(3, 6)
    // It turns round here, so the marker is in front.
    const [n] = markersOf([at('start', 0, 0), at('a', 3, 0, true), at('b', 0, 0.1)], mir)
    expect(n.x).toBeGreaterThan(3 + mir.size[0] / 2)
    // Something stands on that side: it goes to the other.
    const table: Item = { id: 'box-1', kind: 'box', x: 3, y: m.y, z: 0, turn: 0, size: [0.5, 0.3, 0.5] }
    const [other] = markersOf([at('start', 0, 0), at('a', 3, 0, true), at('b', 6, 0)], mir, [table])
    expect(Math.sign(other.y)).toBe(-Math.sign(m.y))
  })

  it('is in the examples, stands free there and is not in the way', () => {
    for (const id of ['mobile', 'full-line']) {
      const { items, route } = examples.find((e) => e.id === id)!.cell
      const robot = mirOf(items)!
      const markers = markersOf(nodesOf(robot, route!), robot, items)
      expect(markers.length).toBeGreaterThan(0)
      for (const m of markers) {
        expect(isMarker(m.id)).toBe(true)
        for (const o of items.filter((i) => i.id !== robot.id)) expect(itemsOverlap(m, o), `${id}: ${m.id} and ${o.id}`).toBe(false)
      }
    }
  })

  it('is part of the collision check: a path over a marker is refused', () => {
    const route = { points: [at('a', 3, 0, true), at('b', 6, 0)] }
    const [m] = markersOf(nodesOf(mir, route), mir)
    route.points.push(at('c', 6, m.y), at('d', 0, m.y))
    const r = planTask({ robot: 'ur10e', gripper: true, joints: [0, -1.57, 1.57, -1.57, -1.57, 0], closed: false, place: { x: 0, y: -8, turn: 0 }, items: [mir], moves: [], route })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.why).toContain('VL-marker')
  })
})

describe('files with a battery and markers', () => {
  const cell = examples.find((e) => e.id === 'full-line')!.cell
  it('come back as they were', () => {
    const back = readCell(writeCell(cell))
    expect(back).toMatchObject({ ok: true, cell: { line: { battery: cell.line!.battery }, route: cell.route } })
  })
  it('of older versions open without them, and wrong values are put right', () => {
    const old = JSON.parse(writeCell(cell))
    delete old.line.battery
    for (const p of [old.route.start, ...old.route.points]) if (p?.stop) delete p.stop.marker
    const back = readCell(JSON.stringify(old))
    expect(back).toMatchObject({ ok: true, cell: { line: { battery: usualBattery } } })
    if (back.ok) expect(markersOf(nodesOf(mirOf(back.cell.items)!, back.cell.route!), mir)).toEqual([])
    old.line.battery = { start: 1, low: 0.7, full: 0.3 }
    const fixed = readCell(JSON.stringify(old))
    if (fixed.ok) expect(fixed.cell.line!.battery.full).toBeGreaterThan(fixed.cell.line!.battery.low)
  })
})
