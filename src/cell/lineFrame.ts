/** From the durations of a line to its run, and from the run to what the cell looks like at any second of it. */
import { CHARGE_RATE, STAND_RATE, driveRate } from './battery.ts'
import { actOf, marksOf, pattern, walkOf } from './acts.ts'
import type { Act, ActKind, Kit } from './acts.ts'
import { toCell, wrapTurn } from './items.ts'
import type { Item } from './items.ts'
import { ROBOT } from './check.ts'
import { downAt, late, worked } from './faults.ts'
import { DOOR_SECONDS, beltLength, laidFor, powerOf } from './line.ts'
import type { Line } from './line.ts'
import { frameAt } from './planner.ts'
import type { Frame } from './planner.ts'
import { batteryAt } from './production.ts'
import type { Battery, Broken, Run, Span, Timing } from './production.ts'
import type { Pose2 } from './route.ts'
import { dutyOf } from './power.ts'
import { runAt } from './shift.ts'
import { theEngine } from './walker.ts'
import type { Walking } from './walker.ts'
import type { HumanoidPlan } from '../humanoid/plan.ts'
import { toDeg } from '../kinematics/math.ts'

/** Metres a part travels on the belts of a line: to the sensor, and from where the arm puts it to the end. */
function ways({ line, base, pick, drop }: Kit['layout']) {
  const half = (id: string) => base.find((i) => i.id === id)!.size[0] / 2 - beltLength(line.part, laidFor(line)) / 2
  // On a table a new part comes to stand where the one before was taken from.
  const belt = base.find((i) => i.id === line.from)!.kind === 'conveyor'
  return { inn: pick && belt ? pick.x + half(line.from) : 0, out: drop ? half(line.to) - drop.x : 0 }
}

/** The numbers of the setup may differ from the ones the movements were planned with, except for those that change the movements. */
export function timingOf(kit: Kit, line: Line = kit.layout.line): Timing {
  const { layout } = kit
  const { speed, interval } = line.belt
  const p = pattern(layout, layout.base)
  const step = layout.pitch / speed
  const { mobile } = layout
  const way = ways(layout)
  const { walker } = kit
  return {
    source: p.fromMobile ? { kind: 'mobile' } : { kind: 'belt', interval, travel: way.inn / speed, step: way.inn ? step : 0 },
    machine: line.machine === null ? null : { run: line.machining, door: DOOR_SECONDS },
    sink: p.toMobile ? { kind: 'mobile' } : layout.drop ? { kind: 'belt', step: walker ? Math.min(way.out, ROOM) / speed : step } : { kind: 'stack', spots: p.spots, change: line.change },
    mobile: mobile && { count: layout.count, inn: mobile.inn.seconds, out: mobile.out.seconds, away: line.trip.away, battery: batteryFor(line, layout.count, p.fromMobile, p.toMobile) },
    act: (kind, n) => marksOf(kit, kind, n),
    ...(walker && {
      duty: dutyOf(walker.robot, powerOf(line), walker.trip && { there: walker.trip.there.seconds, back: walker.trip.back.seconds }),
      lead: walker.come?.seconds ?? 0,
    }),
    ...(line.faults && { faults: line.faults }),
  }
}
/** Metres that the last box has to be away on the belt before a humanoid sets out with the next one. */
const ROOM = 1

/** Outside the cell it is taken to be under way all the time, with the heavier of its two loads. That is the careful side. */
function batteryFor(line: Line, count: number, brings: boolean, takes: boolean): Battery {
  const rate = (loaded: boolean) => driveRate(loaded ? count * line.part.weight : 0)
  return { ...line.battery, inn: rate(brings), out: rate(takes), away: rate(true), stand: STAND_RATE, charge: CHARGE_RATE }
}

export interface LineFrame extends Frame {
  line: true
  /** What each of them does right now. */
  now: { arm: Span; machine: Span | null; mobile: Span | null }
  /** Share of the machine time that is done, or null while it does not run. */
  cutting: number | null
  /** The part in the machine. */
  inside: Item | null
  /** The part the fingers are at: from the way down to it until the arm has left it. */
  touching: string | null
  /** Is a part at the sensor, and how many wait there or behind it? */
  sensor: boolean
  queue: number
  /** Parts put down for good so far, and seconds until the pallet is back or the mobile robot comes. */
  parts: number
  change: number | null
  back: number | null
  /** How full the battery of the mobile robot or of the humanoid is. */
  battery: number | null
  /** What is being repaired: the unit, the item that it is in the cell (the arm is no item), and the seconds that are left. */
  repairs: { who: Broken; id: string; left: number }[]
  /** Seconds that the machine and the conveyors have run until now. They stand while they are repaired. */
  ran: Record<'machine' | 'from' | 'to', number>
}

/** The last entry that has begun by a moment. */
export function lastBefore<T>(list: readonly T[], time: number, start: (v: T) => number): number {
  let [low, high] = [0, list.length]
  while (low < high) {
    const mid = (low + high) >> 1
    if (start(list[mid]) <= time) low = mid + 1
    else high = mid
  }
  return low - 1
}
export const spanAt = (spans: readonly Span[], time: number): Span => spans[Math.max(0, lastBefore(spans, time + 1e-9, (s) => s.start))]

export function lineFrame(kit: Kit, run: Run, line: Line, time: number): LineFrame {
  const { layout, rest } = kit
  const { base, mobile, fixture, pick, drop, top, piled, pitch, count } = layout
  const p = pattern(layout, base)
  const t = Math.min(run.seconds, Math.max(0, time))
  const { speed } = line.belt
  const way = ways(layout)
  const { size, weight, make } = line.part
  const machine = line.machine !== null

  // The arm: the last movement that has begun. After it, the arm stays where it ended.
  const [f, s] = [lastBefore(run.first, t, (v) => v), lastBefore(run.second, t, (v) => v)]
  const [f0, s0] = [run.first[f] ?? -1, run.second[s] ?? -1]
  const [kind, n, at]: [ActKind, number, number] = s0 > f0 ? ['unload', s, s0] : [machine ? 'load' : 'move', f, f0]
  const { downs } = run
  const act: Act | null = n >= 0 && !kit.walker ? actOf(kit, kind, n) : null
  // While it is being repaired it stands where it was.
  const since = worked(downs.arm, at, t)
  const shown = act ? frameAt(act.plan, since) : null
  /** When a movement that began at `start` has come to one of its marks. */
  const reach = (start: number, mark: number) => late(downs.arm, start, start + mark)
  const arm = { joints: shown?.joints ?? rest, grip: shown?.grip ?? 0 }
  const walker = walkerAt(kit, run, t, n, at, since)

  // The mobile robot, or null while it is outside.
  const v = lastBefore(run.visits, t, (o) => o.come)
  const trip = run.visits[v]
  let pose: Pose2 | null = null
  if (mobile && trip) {
    if (t < trip.here) pose = runAt(mobile.inn, worked(downs.mobile, trip.come, t))
    else if (t < trip.go) pose = mobile.inn.end
    else if (t < trip.gone) pose = runAt(mobile.out, worked(downs.mobile, trip.go, t))
  }
  const changing = run.changes[lastBefore(run.changes, t, (c) => c.start)]
  const change = changing && t < changing.end ? changing.end - t : null

  const boxSpan = run.machine.length ? spanAt(run.machine, t) : null
  const { door, cutting } = machineAt(run, line, t)

  const items: Item[] = base.flatMap((i): Item[] => {
    if (walker && i.id === walker.id) return [{ ...i, ...standsAt(walker) }]
    if (mobile && i.id === mobile.id) return pose ? [{ ...i, ...pose }] : []
    if (i.id === line.to && i.kind === 'pallet' && change !== null) return []
    return [i.id === line.machine ? { ...i, door: smooth(door) } : i]
  })
  const truck = mobile && items.find((i) => i.id === mobile.id)

  // The parts. They keep their order, so the ones in the cell are neighbours in the list.
  const lastAct = (k: number) => (machine ? run.second[k] : run.first[k])
  const lastKind: ActKind = machine ? 'unload' : 'move'
  const tripOut = (k: number) => Math.floor((p.both ? k + 1 : k) / count)
  const left = (k: number): number => {
    const from = lastAct(k)
    if (from === undefined) return Infinity
    if (drop) {
      const gone = reach(from, marksOf(kit, lastKind, k).gone)
      return late(downs.to, gone, gone + way.out / speed)
    }
    if (p.toMobile) return run.visits[tripOut(k)]?.gone ?? Infinity
    return run.changes[Math.floor(k / p.spots)]?.start ?? Infinity
  }
  let k = 0
  let high = run.first.length
  while (k < high) {
    const mid = (k + high) >> 1
    if (left(mid) <= t) k = mid + 1
    else high = mid
  }
  const known = p.fromMobile ? (v + 1) * count : run.enter.length
  const here = (on: Item, x: number, y: number, turn: number): Pick<Item, 'x' | 'y' | 'z' | 'turn'> => {
    const [cx, cy] = toCell(on, x, y)
    return { x: cx, y: cy, z: on.z + on.size[2], turn: on.turn + turn }
  }
  const [from, to] = [line.from, line.to].map((id) => base.find((i) => i.id === id)!)
  const onBelt = (m: number): number => {
    let x = speed * worked(downs.from, run.enter[m], t)
    for (let b = 1; b <= m; b++) {
      const gone = run.clear[m - b] ?? Infinity
      const cap = way.inn - b * pitch + (gone <= t ? speed * worked(downs.from, gone, t) : 0)
      if (cap >= way.inn) break
      x = Math.min(x, cap)
    }
    return Math.min(way.inn, x)
  }
  let [held, inside]: [LineFrame['held'], Item | null] = [null, null]
  const carriedBox = walker?.moment.box ?? null
  let [sensor, queue] = [false, 0]
  for (; k < known; k++) {
    if (!p.fromMobile && run.enter[k] > t) break
    const place = whereIs(k)
    if (!place) continue
    const { inside: mounted, ...pose } = place
    const item: Item = { id: `part-${k}`, kind: 'box', size, weight, make, ...pose }
    items.push(item)
    if (mounted) inside = item
  }

  function whereIs(m: number): (Pick<Item, 'x' | 'y' | 'z' | 'turn' | 'stage'> & { inside?: true }) | null {
    const start = run.first[m]
    const one = start !== undefined ? marksOf(kit, machine ? 'load' : 'move', m) : null
    const raw = machine ? { stage: 'raw' as const } : {}
    if (!one || t < reach(start, one.taken)) {
      if (pick) {
        const x = onBelt(m)
        const still = x >= way.inn - 1e-6 || (m > 0 && x <= way.inn - pitch * countAhead(m) + 1e-6 && x >= way.inn - pitch * countAhead(m) - 1e-6)
        if (still) queue++
        if (x >= way.inn - 1e-6) sensor = true
        return { ...here(from, x - way.inn + pick.x, pick.y, pick.turn), ...raw }
      }
      return truck ? { ...here(truck, top[p.source(m)].x, top[p.source(m)].y, top[p.source(m)].turn), ...raw } : null
    }
    if (kit.walker) {
      if (at === start && carriedBox) return inHands(m)
      // Between the lift and the first moment with it in its hands, it still stands where it was.
      if (at === start && t < reach(start, one.placing)) return { ...here(from, pick!.x, pick!.y, pick!.turn) }
    }
    const letGo = (a: Act) => a.plan.steps.find((o) => o.kind === 'release')!.start
    const inHand = (a: Act, from: number) => at === from && act === a && t < reach(from, letGo(a))
    if (!kit.walker && inHand(one as Act, start)) return carried(m, raw)
    if (machine) {
      const again = run.second[m]
      const two = again !== undefined ? actOf(kit, 'unload', m) : null
      if (!two || t < reach(again, two.taken)) {
        const closed = reach(start, one.seconds)
        const cut = late(downs.machine, closed, closed + DOOR_SECONDS)
        const done = t >= late(downs.machine, cut, cut + line.machining)
        const on = base.find((i) => i.id === fixture!.to)!
        const [x, y] = toCell(on, fixture!.x, fixture!.y)
        return { x, y, z: on.z + layout.inside, turn: on.turn + fixture!.turn, stage: done ? 'finished' : 'raw', inside: true }
      }
      if (inHand(two, again)) return carried(m, { stage: 'finished' })
    }
    const finished = machine ? { stage: 'finished' as const } : {}
    if (drop) {
      const away = marksOf(kit, lastKind, m).gone
      const gone = reach(lastAct(m), away)
      const moving = Math.max(0, downs.arm.length || downs.to.length ? worked(downs.to, Math.min(gone, t), t) : t - lastAct(m) - away)
      return { ...here(to, drop.x + speed * moving, 0, drop.turn), ...finished }
    }
    if (p.toMobile) {
      const spot = top[p.slot(m)]
      return truck ? { ...here(truck, spot.x, spot.y, spot.turn), ...finished } : null
    }
    const { x, y, z, turn } = piled[p.slot(m)]
    return { x, y, z, turn, ...finished }
  }
  /** Parts still in front of this one on the belt. */
  function countAhead(m: number): number {
    let ahead = 0
    while (m - ahead - 1 >= 0 && (run.clear[m - ahead - 1] ?? Infinity) > t) ahead++
    return ahead
  }
  function inHands(m: number) {
    const { pos, quat } = carriedBox!
    void m
    return { x: pos[0], y: pos[1], z: pos[2], turn: turnOf(quat) }
  }
  function carried(m: number, stage: { stage?: Item['stage'] }) {
    const { pos, quat } = shown!.held!
    held = { id: `part-${m}`, pos, quat }
    return { x: pos[0], y: pos[1], z: pos[2], turn: turnOf(quat), ...stage }
  }

  const next = run.visits[v + 1]
  return {
    line: true, step: -1, ...arm, items, held,
    ...(walker && { walker, carried: carriedBox && { id: `part-${n}`, ...carriedBox } }),
    now: { arm: spanAt(run.arm, t), machine: boxSpan, mobile: run.mobile.length ? spanAt(run.mobile, t) : null },
    cutting, inside, sensor, queue,
    touching: act && t < reach(at, act.seconds) && !['move', 'return'].includes(act.plan.steps[shown!.step].kind) ? `part-${n}` : null,
    parts: Math.max(0, lastBefore(run.done, t, (d) => d) + 1),
    change,
    back: mobile && !pose && next ? next.come - t : null,
    battery: run.battery.length ? batteryAt(run, t) : null,
    repairs: (Object.keys(downs) as Broken[]).flatMap((who) => {
      const down = downAt(downs[who], t)
      if (!down) return []
      return [{ who, id: who === 'arm' ? (kit.walker?.id ?? ROBOT) : who === 'mobile' ? mobile!.id : who === 'machine' ? line.machine! : line[who], left: down[1] - t }]
    }),
    ran: { machine: worked(downs.machine, 0, t), from: worked(downs.from, 0, t), to: worked(downs.to, 0, t) },
  }
}
/** How far the door is open, and how far the cut is. During a repair both stay as they are. */
function machineAt(run: Run, line: Line, t: number): { door: number; cutting: number | null } {
  if (!run.machine.length) return { door: 1, cutting: null }
  let i = Math.max(0, lastBefore(run.machine, t + 1e-9, (s) => s.start))
  // The pieces of work on both sides of a repair belong together.
  if (run.machine[i].why === 'broken') i--
  const { why } = run.machine[i]
  if (why !== 'closing' && why !== 'run' && why !== 'opening') return { door: 1, cutting: null }
  let first = i
  while (first > 1 && run.machine[first - 1].why === 'broken' && run.machine[first - 2].why === why) first -= 2
  const long = why === 'run' ? line.machining : run.downs.machine.length ? DOOR_SECONDS : run.machine[i].seconds
  const share = Math.min(1, worked(run.downs.machine, run.machine[first].start, t) / long)
  return { door: why === 'closing' ? 1 - share : why === 'opening' ? share : 0, cutting: why === 'run' ? share : null }
}
const turnOf = (quat: readonly number[]) => (2 * Math.atan2(quat[2], quat[3]) * 180) / Math.PI

/** The humanoid of a line at a moment: on its way to the boxes, with one of them, at the station, or waiting. */
function walkerAt({ walker, ...kit }: Kit, run: Run, t: number, n: number, began: number, since: number): Walking | null {
  const engine = theEngine()
  if (!walker || !engine) return null
  const stop = run.stops[lastBefore(run.stops, t, (s) => s.go)]
  const { come, trip } = walker
  const waiting: [HumanoidPlan, number] = [walker.acts['move 0'].walk, 0]
  const [plan, time] =
    stop && stop.go >= began ? (t < stop.end ? [trip!.there, t - stop.go] : [trip!.back, t - stop.end])
    : n >= 0 ? [walkOf({ walker, ...kit }, n).walk, since]
    : come ? [come, worked(run.downs.arm, 0, t)] : waiting
  const busy = time < plan.seconds
  return {
    id: walker.id, job: -1, moment: engine.poseAt(plan, Math.min(plan.seconds, time)),
    stage: busy ? (plan.stages.findLast((s) => s.start <= time + 1e-9)?.kind ?? null) : null,
  }
}
/** Where its body is, seen from above. */
function standsAt({ moment: { root: { pos, quat } } }: Walking): Pick<Item, 'x' | 'y' | 'turn'> {
  return { x: pos[0], y: pos[1], turn: wrapTurn(toDeg(Math.atan2(2 * (quat[3] * quat[2] + quat[0] * quat[1]), 1 - 2 * (quat[1] ** 2 + quat[2] ** 2)))) }
}
const smooth = (u: number) => u * u * (3 - 2 * u)
