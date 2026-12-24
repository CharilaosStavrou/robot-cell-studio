/** The mobile robot: how it drives, what it carries, and how it works together with the arm. */
import { describe, expect, it } from 'vitest'
import { anyTouch } from '../src/collision/arm.ts'
import { ROBOT, itemSolids, obstacles, poseHits, standSolids } from '../src/cell/check.ts'
import { CORRIDOR, CORRIDOR_MUTED, DRIVE, bumpOn, motionsBetween, poseAt } from '../src/cell/drive.ts'
import { examples } from '../src/cell/examples.ts'
import { findFixes } from '../src/cell/fixes.ts'
import type { Fix } from '../src/cell/fixes.ts'
import { kinds, toItem } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import { ridersOf } from '../src/cell/place.ts'
import { frameAt, planJob, stretchAt, tripAt } from '../src/cell/planner.ts'
import type { Failure, Plan, PlanInput } from '../src/cell/planner.ts'
import { carry, checkTop, linkMoves, nodesOf, withStop } from '../src/cell/route.ts'
import type { Point, Route, StopKind } from '../src/cell/route.ts'
import { planTask } from '../src/cell/shift.ts'
import { mirSpecs } from '../src/robots/catalog.ts'
import { fence, input, move, part, place, table } from './task.ts'

const mir = (x: number, y: number, turn = 0): Item => ({ id: 'mir-1', kind: 'mir', x, y, z: 0, turn, size: [...kinds.mir.size] })
const p = (n: number, x: number, y: number, kind?: StopKind, seconds = 0): Point => ({ id: `p${n}`, x, y, ...(kind && { stop: { kind, seconds } }) })
const path = (...points: Point[]): Route => ({ points })
const both = (i: PlanInput): Plan => {
  const r = planTask(i)
  if (!r.ok) throw new Error(r.why)
  return r.plan
}
const fails = (i: PlanInput): Failure => {
  const r = planTask(i)
  if (r.ok) throw new Error('This should not work.')
  return r
}
const alone = (items: Item[], route: Route) => input('ur10e', items, [], { route, place: { x: 0, y: -8, turn: 0 } })

/** Goes through a plan moment by moment and checks both robots without the planner's own shortcuts. */
function audit(i: PlanInput, plan: Plan) {
  const trip = plan.mir!
  const robot = i.items.find((o) => o.id === trip.id)!
  for (let t = 0; t <= plan.seconds; t += 0.05) {
    const { items, joints, grip, held } = frameAt(plan, t)
    const riders = ridersOf(trip.id, items)
    riders.delete(held?.id ?? '')
    const mine = items.filter((o) => o.id === trip.id || riders.has(o.id))
    const moving = stretchAt(trip, t).poses !== undefined && t < stretchAt(trip, t).start + stretchAt(trip, t).seconds
    if (moving) {
      const solids = mine.flatMap((o) => itemSolids(o))
      for (const o of items.filter((o) => !mine.includes(o) && o.id !== held?.id)) expect(anyTouch(solids, itemSolids(o)), `${o.id} at ${t}`).toBe(false)
      expect(anyTouch(solids, standSolids(i.place))).toBe(false)
      expect(poseHits(i.robot, joints, grip, obstacles(i.place, mine)).items, `arm at ${t}`).toEqual([])
    }
    // Hands off while it drives.
    const { kind, move: m } = plan.steps[frameAt(plan, t).step]
    const uses = i.route ? linkMoves(i.items, i.moves, i.route)[m]?.uses : null
    if ((uses === 'load' && ['place', 'release', 'retreat'].includes(kind)) || (uses === 'unload' && ['approach', 'grip', 'lift'].includes(kind))) {
      expect(moving, `${kind} at ${t}`).toBe(false)
    }
    expect(items.find((o) => o.id === trip.id)!.size).toEqual(robot.size)
  }
}

describe('driving', () => {
  const nodes = (route: Route, turn = 0) => nodesOf(mir(0, 0, turn), route)

  it('keeps to the official top speed and reaches it on a long straight way', () => {
    const { motions } = motionsBetween(nodes(path(p(1, 20, 0))), 0, 1, 0)
    expect(motions.map((m) => m.kind)).toEqual(['drive'])
    const { poses, dt } = motions[0]
    const speeds = poses.slice(1).map((q, i) => Math.hypot(q.x - poses[i].x, q.y - poses[i].y) / dt)
    expect(mirSpecs.speed).toMatchObject({ value: 2, unit: 'm/s' })
    expect(mirSpecs.speed.source).toContain('mobile-industrial-robots.com')
    expect(Math.max(...speeds)).toBeLessThanOrEqual(2 + 1e-6)
    expect(Math.max(...speeds)).toBeGreaterThan(1.99)
    expect(poses.at(-1)).toMatchObject({ x: 20, y: 0 })
  })

  it('speeds up and slows down softly, also through curves', () => {
    const { motions } = motionsBetween(nodes(path(p(1, 4, 0), p(2, 4, 4), p(3, 8, 6))), 0, 3, 0)
    expect(motions.map((m) => m.kind)).toEqual(['drive'])
    const { poses, dt } = motions[0]
    const speeds = [0, ...poses.slice(1).map((q, i) => Math.hypot(q.x - poses[i].x, q.y - poses[i].y) / dt), 0]
    const spins = [0, ...poses.slice(1).map((q, i) => ((q.turn - poses[i].turn) * Math.PI) / 180 / dt), 0]
    const pulls = speeds.slice(1).map((v, i) => (v - speeds[i]) / dt)
    // The last sample is cut short to end exactly at the point, so it is left out.
    for (const [i, a] of pulls.slice(0, -2).entries()) {
      expect(Math.abs(a)).toBeLessThan(DRIVE.accel * 1.05)
      if (i) expect(Math.abs(a - pulls[i - 1])).toBeLessThan(DRIVE.accel * 0.3)
      expect(Math.abs(speeds[i] * spins[i])).toBeLessThan(DRIVE.sideways * 1.05)
      expect(Math.abs(spins[i])).toBeLessThan(DRIVE.spin * 1.02)
    }
  })

  it('always faces the way it drives, like a robot with two driven wheels', () => {
    const { motions } = motionsBetween(nodes(path(p(1, 3, 0), p(2, 3, 3)), 40), 0, 2, 40)
    expect(motions.map((m) => m.kind)).toEqual(['turn', 'drive'])
    const { poses } = motions[1]
    poses.slice(1).forEach((q, i) => {
      const [dx, dy] = [q.x - poses[i].x, q.y - poses[i].y]
      if (Math.hypot(dx, dy) < 0.002) return
      const off = Math.atan2(dy, dx) - (((q.turn + poses[i].turn) / 2) * Math.PI) / 180
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(0.02)
    })
  })

  it('turns on the spot at stations, sharp corners and corners without room', () => {
    const kindsFor = (route: Route) => motionsBetween(nodes(route), 0, route.points.length, 0).motions.map((m) => m.kind)
    expect(kindsFor(path(p(1, 3, 0), p(2, 3, 3)))).toEqual(['drive'])
    expect(kindsFor(path(p(1, 3, 0, 'wait'), p(2, 3, 3)))).toEqual(['drive', 'turn', 'drive'])
    expect(kindsFor(path(p(1, 3, 0), p(2, 0.5, 0.5)))).toEqual(['drive', 'turn', 'drive'])
    expect(kindsFor(path(p(1, 3, 0), p(2, 3, 0.4)))).toEqual(['drive', 'turn', 'drive'])
    const [, turn] = motionsBetween(nodes(path(p(1, 3, 0, 'wait'), p(2, 3, 3))), 0, 2, 0).motions
    expect(new Set(turn.poses.map((q) => `${q.x},${q.y}`)).size).toBe(1)
    expect(turn.poses.at(-1)!.turn).toBeCloseTo(90, 6)
  })

  it('takes a curve on the spot when only that has room', () => {
    // A post stands on the inside of the corner: the curve would cut it, the square corner does not.
    const post: Item = { id: 'box-9', kind: 'box', x: 2.5, y: 0.5, z: 0, turn: 0, size: [0.1, 0.1, 0.8], weight: 1 }
    const items = [mir(0, -4), post]
    const near = path(p(1, 3.05, -4), p(2, 3.05, 1.5))
    expect(both(alone(items, near)).mir!.stretches.map((s) => s.kind)).toEqual(['drive'])
    const tight = [mir(0, 0), { ...post, x: 2.59, y: 0.42 }]
    expect(both(alone(tight, path(p(1, 3, 0), p(2, 3, 3)))).mir!.stretches.map((s) => s.kind)).toEqual(['drive', 'turn', 'drive'])
  })

  it('plans a path without any task for the arm', () => {
    const plan = both(alone([mir(1, 1.2)], path(p(1, 3, 1.2, 'wait', 4), p(2, 5, 1.2))))
    expect(plan.mir!.stretches.map((s) => s.kind)).toEqual(['drive', 'wait', 'drive'])
    expect(plan.mir!.stretches[1].seconds).toBe(4)
    expect(plan.mir!.waits).toEqual({ arm: 0, mir: 4 })
    expect(frameAt(plan, plan.seconds).items.find((i) => i.kind === 'mir')).toMatchObject({ x: 5, y: 1.2 })
    expect(frameAt(plan, 0).items.find((i) => i.kind === 'mir')).toMatchObject({ x: 1, y: 1.2 })
  })
})

describe('the load', () => {
  it('counts everything on top against the official 250 kg', () => {
    const on = (w: number) => [mir(2, 2), part(1, 1.8, 2, 0.303, w), part(2, 2.2, 2, 0.303, 100)]
    expect(mirSpecs.payload.value).toBe(250)
    expect(checkTop(on(150), on(150)[0])).toMatchObject({ ok: true, load: 250 })
    const heavy = checkTop(on(151), on(151)[0])
    expect(heavy.ok).toBe(false)
    expect(heavy.text).toBe('Too heavy: 251 kg of 250 kg on the MiR250.')
    expect(fails(alone(on(151), path(p(1, 4, 2))))).toMatchObject({ cause: 'top' })
  })

  it('counts a part that stands on another part', () => {
    const items = [mir(2, 2), part(1, 2, 2, 0.303, 200), part(2, 2, 2, 0.363, 60)]
    expect(checkTop(items, items[0])).toMatchObject({ ok: false, load: 260 })
  })

  it('says when a part hangs over the edge, whichever way the robot faces', () => {
    for (const turn of [0, 30, 90]) {
      const base = [mir(0, 0), part(1, 0.33, 0, 0.303), part(2, 0.36, 0.2, 0.303)]
      const items = carry(base, 'mir-1', { x: 2, y: 2, turn })
      expect(checkTop(items, items[0])).toMatchObject({ ok: false, part: 'box-2' })
      expect(checkTop(items.slice(0, 2), items[0]).ok).toBe(true)
    }
  })

  it('moves with the robot and keeps its place on top', () => {
    const items = [mir(1, 1.5), part(1, 1.2, 1.6, 0.303), part(2, 1.2, 1.6, 0.363)]
    const plan = both(alone(items, path(p(1, 3, 1.5), p(2, 3, 4))))
    for (const t of [0, 2, plan.seconds / 2, plan.seconds]) {
      const now = frameAt(plan, t).items
      const at = tripAt(plan.mir!, t)
      for (const i of [1, 2]) {
        const [x, y] = toItem(at, now[i].x, now[i].y)
        expect(x).toBeCloseTo(0.2, 3)
        expect(y).toBeCloseTo(0.1, 3)
        expect(now[i].z).toBe(items[i].z)
      }
    }
  })

  it('stops a task that would overload it, and offers to leave parts out', () => {
    const items = [table(1, 0.1, -0.7), mir(0.4, 0.85), part(1, 0, -0.55), part(2, 0.3, -0.55), { ...part(3, 0.65, 0.85, 0.303, 248) }]
    const i = input('ur10e', items, [move(1, 'mir-1', -0.2), move(2, 'mir-1', 0)], { route: withStop(path(p(1, 3, 0.85)), 'start', { kind: 'load', seconds: 0 }) })
    const lighter = { ...i, items: items.map((o) => (o.id === 'box-3' ? { ...o, weight: 200 } : o)) }
    expect(planTask(lighter).ok).toBe(true)
    const heavy = { ...i, items: items.map((o) => (o.kind === 'box' && o.id !== 'box-3' ? { ...o, weight: 1.5 } : o)) }
    const f = fails(heavy)
    expect(f).toMatchObject({ cause: 'top', move: 1 })
    const [fix] = findFixes(heavy, f)
    expect(fix.text).toBe('The task works without Box 2.')
    solves(heavy, fix)
  })
})

/** Applies a fix to the input, as the app does, and expects a plan. */
function solves(i: PlanInput, fix: Fix) {
  const next = { ...i, ...('items' in fix && fix.items && { items: fix.items }), ...('moves' in fix && { moves: fix.moves }), ...('route' in fix && { route: fix.route }) }
  expect(planTask(next).ok, fix.text).toBe(true)
  return next
}

describe('blocked paths', () => {
  const block: Item = { id: 'cnc-9', kind: 'cnc', x: 3.5, y: 2, z: 0, turn: 0, size: [1.4, 1, 1.7] }

  it('names what blocks the way, and where', () => {
    const f = fails(alone([mir(1, 2), block], path(p(1, 6, 2))))
    expect(f).toMatchObject({ cause: 'drive', blocker: 'cnc-9', after: 0 })
    expect(f.why).toBe('Between the start and point 1, the MiR250 would run into CNC machine 9.')
    expect(f.bump!.x).toBeGreaterThan(2)
    expect(f.bump!.x).toBeLessThan(3)
  })

  it('suggests a free route that really is free', () => {
    const i = alone([mir(1, 2), block], path(p(1, 6, 2)))
    const fixes = findFixes(i, fails(i))
    const fix = fixes.find((x) => x.kind === 'route')!
    expect(fix.text).toMatch(/There is a free way around CNC machine 9, with \d new points?\./)
    const next = solves(i, fix)
    expect(next.route!.points.at(-1)).toEqual(i.route!.points[0])
    audit(next, both(next))
    const aside = fixes.find((x) => x.kind === 'items')
    if (aside) solves(i, aside)
  })

  it('finds the gap in a fence, and says so when there is none', () => {
    const wall = (n: number, y: number, w: number): Item => ({ ...fence(3.5, y, w, 1.8, 90), id: `fence-${n}` })
    const open = alone([mir(1, 2), wall(1, 1.5, 5), wall(2, 8, 5)], path(p(1, 6, 2)))
    const f = fails(open)
    expect(f.blocker).toBe('fence-1')
    const way = findFixes(open, f).find((x) => x.kind === 'route')!
    const next = solves(open, way)
    expect(Math.max(...next.route!.points.map((q) => q.y))).toBeGreaterThan(4)
    // Closed all round the robot.
    const shut = [wall(1, 2, 3), { ...wall(2, 2, 3), x: 0 }, { ...fence(1.75, 0.5, 3.5, 1.8), id: 'fence-3' }, { ...fence(1.75, 3.5, 3.5, 1.8), id: 'fence-4' }]
    const closed = alone([mir(1.5, 2), ...shut], path(p(1, 6, 2)))
    expect(findFixes(closed, fails(closed)).filter((x) => x.kind === 'route')).toEqual([])
  })

  it('counts the load: a high part does not fit under a table where the robot alone does', () => {
    const roof: Item = { ...block, id: 'table-9', kind: 'table', size: [1, 1.5, 0.75] }
    const under = path(p(1, 6, 2))
    expect(planTask(alone([mir(1, 2), roof], under)).ok).toBe(true)
    const tall: Item = { ...part(1, 1, 2, 0.303), size: [0.2, 0.2, 0.6] }
    const f = fails(alone([mir(1, 2), roof, tall], under))
    expect(f.why).toBe('Between the start and point 1, the load on the MiR250 would run into Table 9.')
  })

  it('sees the stand of the arm, and a place without room to turn', () => {
    const beside = input('ur10e', [mir(2, 0, 180)], [], { route: path(p(1, -2, 0)) })
    const f = fails(beside)
    expect(f.why).toContain('would run into the robot stand')
    expect(findFixes(beside, f)[0].kind).toBe('route')
    const lane = [mir(2, 2), { ...fence(2.5, 2.4, 3, 1.8), id: 'fence-1' }, { ...fence(2.5, 1.6, 3, 1.8), id: 'fence-2' }]
    const g = fails(alone(lane, path(p(1, 3, 2, 'wait'), p(2, 1, 2.05))))
    expect(g.why).toMatch(/There is no room to turn at point 1: the MiR250 would run into Fence \d\./)
  })

  it('has a check that is not blind between two poses at full speed', () => {
    const { motions } = motionsBetween(nodesOf(mir(0, 0), path(p(1, 20, 0))), 0, 1, 0)
    const thin: Item = { ...fence(10, 0, 0.3, 1.8, 90) }
    for (const x of [10, 10.02, 10.05, 10.09]) {
      expect(bumpOn(motions[0], mir(0, 0), [mir(0, 0), { ...thin, x }], { x: 0, y: 5, turn: 0 }).bump?.id).toBe('fence-1')
    }
    expect(poseAt(motions[0], 1e9)).toMatchObject({ x: 20 })
    expect(ROBOT).toBe('robot')
  })
})

describe('the corridor of the MiR250', () => {
  it('is 1450 mm in the default setup and 850 mm only with muted fields', () => {
    expect([mirSpecs.corridor.value, mirSpecs.corridorMuted.value]).toEqual([1450, 850])
    expect(CORRIDOR).toBeCloseTo(0.435, 9)
    expect(CORRIDOR_MUTED).toBeCloseTo(0.135, 9)
  })

  it('is measured beside the driving robot, not while it turns on the spot', () => {
    const wall = (gap: number): Item => ({ ...fence(1.5, 0.29 + gap + 0.025, 3, 1.8) })
    const gapOf = (gap: number) => both(alone([mir(0, 0), wall(gap)], path(p(1, 3, 0)))).mir!.tight
    expect(gapOf(0.44)).toBe(null)
    expect(gapOf(0.4)).toMatchObject({ id: 'fence-1' })
    expect(gapOf(0.4)!.gap).toBeCloseTo(0.4, 2)
    // It turns in the middle of a corridor of 1450 mm, where its corners come closer than its sides.
    const back = both(alone([mir(0, 0), wall(0.436)], path(p(1, 1.5, 0), p(2, 0, 0)))).mir!
    expect(back.stretches.some((s) => s.kind === 'turn')).toBe(true)
    expect(back.tight).toBe(null)
  })
})

describe('both robots together', () => {
  const cell = examples.find((e) => e.id === 'mobile')!.cell
  const example = input('ur10e', cell.items, cell.job!.moves, { joints: cell.robot.joints, route: cell.route })

  it('plays the example: the arm waits, loads three parts, and the robot takes them away', () => {
    const plan = both(example)
    audit(example, plan)
    const trip = plan.mir!
    const arrives = trip.stretches[0].seconds
    expect(plan.steps[0]).toMatchObject({ kind: 'wait', start: 0 })
    expect(plan.steps[0].seconds).toBeCloseTo(arrives, 6)
    const last = plan.steps.findLast((s) => s.kind === 'retreat')!
    const goes = trip.stretches.find((s) => s.start > arrives && s.poses)!
    expect(goes.start).toBeGreaterThanOrEqual(last.start + last.seconds - 1e-6)
    expect(trip.stretches.filter((s) => s.kind === 'served')).toHaveLength(3)
    expect(trip.stretches.at(-1)).toMatchObject({ kind: 'hand', node: 4, seconds: 5 })
    // The MiR250 has the corridor of its default setup, 1450 mm, all the way.
    expect(trip.tight).toBe(null)
    // Every second of both robots is accounted for.
    for (const list of [plan.steps, trip.stretches]) list.slice(1).forEach((s, i) => expect(s.start).toBeCloseTo(list[i].start + list[i].seconds, 6))
    expect(trip.waits.arm).toBeCloseTo(arrives, 6)
    expect(trip.waits.mir).toBeCloseTo(trip.stretches.filter((s) => s.kind === 'wait').reduce((a, s) => a + s.seconds, 0), 6)
    const end = frameAt(plan, plan.seconds).items
    for (const id of ['box-1', 'box-2', 'box-3']) {
      const box = end.find((i) => i.id === id)!
      expect(ridersOf('mir-1', end).has(id)).toBe(true)
      expect(Math.hypot(box.x - 4.3, box.y - 1.1)).toBeLessThan(0.5)
    }
  })

  it('takes a part off again at an unloading station', () => {
    const items = [table(1, 0.2, 0.8), mir(3, -0.9, 180), part(1, 3.1, -0.9, 0.303)]
    const i = input('ur10e', items, [move(1, 'table-1')], { route: path(p(1, 0.3, -0.9, 'unload'), p(2, 3, -0.9)) })
    const plan = both(i)
    audit(i, plan)
    expect(plan.steps.filter((s) => s.kind !== 'wait')[0]).toMatchObject({ kind: 'approach' })
    const end = frameAt(plan, plan.seconds).items
    expect(end.find((o) => o.id === 'box-1')).toMatchObject({ x: 0.2, y: 0.8, z: 0.6 })
    // It drives off once the part is lifted, or a little later, but not before.
    const lift = plan.steps.find((s) => s.kind === 'lift')!
    expect(plan.mir!.stretches.findLast((s) => s.poses)!.start).toBeGreaterThan(lift.start + lift.seconds - 1e-6)
  })

  it('lets the arm go on with other parts while the robot drives', () => {
    const items = [table(1, 0.1, 0.75), table(2, 0.9, 0.1, 90), mir(4, -0.95, 180), part(1, 0.1, 0.65), part(2, -0.2, 0.65)]
    const i = input('ur10e', items, [move(1, 'table-2', 0, 0), move(2, 'mir-1')], { route: path(p(1, 0.1, -0.95, 'load'), p(2, 4, -0.95)) })
    const plan = both(i)
    audit(i, plan)
    expect(plan.steps[0]).toMatchObject({ kind: 'approach', start: 0 })
    expect(plan.mir!.stretches[0]).toMatchObject({ kind: 'drive', start: 0 })
  })

  it('makes them wait for each other when they would come too close', () => {
    // The robot has to pass right under the way of the arm between the two tables.
    const items = [table(1, -0.1, 0.75), table(2, -0.1, -0.75), mir(0.75, 2.6, -90), { ...part(3, 0.75, 2.6, 0.303), size: [0.3, 0.3, 0.75] as [number, number, number] }, part(1, 0.2, 0.65), part(2, -0.1, 0.65)]
    const i = input('ur10e', items, [move(1, 'table-2'), move(2, 'table-2', -0.3)], { route: path(p(1, 0.75, -2.6)) })
    const plan = both(i)
    audit(i, plan)
    expect(plan.mir!.waits.mir + plan.mir!.waits.arm).toBeGreaterThan(0)
  })

  it('waits as long as a waiting point says, and longer when an arm task is linked to it', () => {
    const items = [table(1, 0.1, 0.75), table(2, 0.9, 0.1, 90), mir(4, -1.6, 180), part(1, 0.1, 0.65)]
    const route = path(p(1, 2, -1.6, 'wait', 3), p(2, 0, -1.6))
    const free = both(input('ur10e', items, [move(1, 'table-2')], { route }))
    expect(free.mir!.waits.mir).toBeCloseTo(3, 6)
    const tied = both(input('ur10e', items, [{ ...move(1, 'table-2'), at: 'p1' }], { route }))
    expect(tied.steps[0].kind).toBe('wait')
    expect(tied.mir!.waits.mir).toBeGreaterThan(5)
  })

  it('says when a station is missing or comes too late, and offers one that works', () => {
    const none = { ...example, moves: example.moves.map(({ at: _, ...m }) => m), route: { points: example.route!.points.map(({ stop: _, ...q }) => q) } }
    const f = fails(none)
    expect(f).toMatchObject({ cause: 'station', why: 'Box 1 goes onto the MiR250, but the path has no "Load here" station yet.' })
    const [fix] = findFixes(none, f)
    expect(fix.text).toContain('at point 1')
    solves(none, fix)
    const two = { ...example, route: withStop(example.route!, 'p2', { kind: 'load', seconds: 0 }), moves: example.moves.map((m, i) => ({ ...m, at: i ? 'p1' : 'p2' })) }
    expect(fails(two)).toMatchObject({ cause: 'order', move: 1 })
  })

  it('moves a station that is out of reach', () => {
    const far = { ...example, route: { points: example.route!.points.map((q) => (q.id === 'p1' ? { ...q, y: -1.6, x: 0.8 } : q)) } }
    const f = fails(far)
    expect(f).toMatchObject({ cause: 'reach', end: 'spot' })
    const fix = findFixes(far, f).find((x) => x.kind === 'route')!
    expect(fix.text).toMatch(/Moving point 1 by \d+ mm closer to the arm makes the task work\./)
    solves(far, fix)
  })

  it('leaves tasks without a path exactly as they were', () => {
    const items = [table(1, 0.1, -0.62), mir(0.4, 0.8), part(1, 0.15, -0.5)]
    const i = input('ur10e', items, [move(1, 'mir-1')])
    expect(planTask(i)).toEqual(planJob(i))
    const plan = planTask(i)
    expect(plan.ok && plan.plan.mir).toBe(undefined)
    expect(plan.ok && plan.plan.steps.map((s) => s.kind)).toEqual(['approach', 'grip', 'lift', 'move', 'place', 'release', 'retreat', 'return'])
    expect(place).toEqual({ x: 0, y: 0, turn: 0 })
  })
})
