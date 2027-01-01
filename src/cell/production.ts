/**
 * Runs a production line for hours, without drawing or planning anything. It knows only how
 * long each step takes and what has to wait for what, so a whole shift takes milliseconds.
 *
 * There is one arm, and its steps come in a fixed order. So the run goes from one step of the
 * arm to the next: each starts as soon as the arm is free, the part is there, the door is open
 * and there is a free place to put it. Everything else follows from these moments.
 */
import type { ActKind, Marks } from './acts.ts'
import type { BatterySetup } from './battery.ts'
import { Wear, breaks, downAt, late, runsOn, shared, units } from './faults.ts'
import type { Down, Faults, Pause, Unit } from './faults.ts'
import { Batteries } from './power.ts'
import type { Duty } from './power.ts'

/** Every duration in the line, in seconds. */
export interface Timing {
  source:
    | {
        kind: 'belt'
        /** From one part to the next, where they come from. */
        interval: number
        /** From the start of the belt to the sensor, and from one place in the queue to the next. Both are zero on a table with one place. */
        travel: number
        step: number
      }
    | { kind: 'mobile' }
  machine: { run: number; door: number } | null
  sink:
    | { kind: 'belt'; step: number }
    /** Places on a pallet, and how long it takes until an empty one stands there. */
    | { kind: 'stack'; spots: number; change: number }
    | { kind: 'mobile' }
  /** Parts per trip, the drive in and out, and the time outside the cell. */
  mobile: { count: number; inn: number; out: number; away: number; battery?: Battery } | null
  act: (kind: ActKind, n: number) => Marks
  /** Only when a humanoid does the work: its batteries, and the seconds of its walk to the first box. */
  duty?: Duty
  lead?: number
  /** What may break down. Without it nothing does. */
  faults?: Faults
}

/** Shares of a full battery, and what is used or won per second. */
export interface Battery extends BatterySetup {
  inn: number
  out: number
  away: number
  stand: number
  charge: number
}

export type State = 'working' | 'waiting' | 'blocked' | 'away' | 'battery' | 'down'
export type Why =
  | 'act' | 'part' | 'door' | 'machine' | 'place' | 'pallet' | 'mobile' | 'crossing'
  | 'run' | 'closing' | 'opening' | 'unload'
  | 'drive' | 'served' | 'cell' | 'arm' | 'outside' | 'charging' | 'end'
  /** Only a humanoid: on its way to the first box, to the station and back, waits there for a battery, changes it, has none left. */
  | 'come' | 'toStation' | 'fromStation' | 'spare' | 'swap' | 'empty'
  /** It has broken down and is being repaired. */
  | 'broken'
/** What someone does for a while, and why. */
export interface Span {
  start: number
  seconds: number
  state: State
  why: Why
}
export interface Visit {
  /** Starts to drive in, stands at the station, starts to leave, and is out of the cell. */
  come: number
  here: number
  go: number
  gone: number
}

/** The humanoid goes to the station, is there, the swap or the charging begins and ends, and it is back. */
export interface Stop {
  go: number
  there: number
  begin: number
  end: number
  back: number
}

export interface Run {
  seconds: number
  /** For each part: when it enters the belt, when the sensor stops it, and when the arm is clear of the belt again. */
  enter: number[]
  arrive: number[]
  clear: number[]
  /** When the arm starts to take it for the first time, and for the second time out of the machine. */
  first: number[]
  second: number[]
  /** When it has been put down for good. */
  done: number[]
  /** Which of these a part uses. */
  visits: Visit[]
  changes: { start: number; end: number }[]
  /** Whoever does the line: the arm, or a humanoid. */
  arm: Span[]
  machine: Span[]
  mobile: Span[]
  /** Seconds that new parts had to wait because the belt was full, and the longest queue. */
  held: number
  queue: number
  /** The battery of the mobile robot or of the humanoid: how full it is at some moments, evenly in between, and when it charges. */
  battery: [number, number][]
  charges: { start: number; end: number }[]
  /** The first moment the battery is empty. The run goes on as if it were not, so the app has to say it. */
  flat: number | null
  /** The humanoid at the battery station, and when it stopped for good because there is none. */
  stops: Stop[]
  stopped: number | null
  /** The repairs of whoever does the line, the machine, the conveyor that brings parts and the one that takes them away, and the mobile robot. */
  downs: Record<Broken, Down[]>
}
export type Broken = 'arm' | 'machine' | 'from' | 'to' | 'mobile'
export const noDowns = (): Run['downs'] => ({ arm: [], machine: [], from: [], to: [], mobile: [] })

/** A list of what someone does, without gaps. Neighbours of the same kind become one. */
class Log {
  readonly spans: Span[] = []
  at = 0
  until(end: number, state: State, why: Why) {
    if (end <= this.at + 1e-9) return
    const last = this.spans.at(-1)
    if (last && last.state === state && last.why === why && why !== 'act' && why !== 'run') last.seconds = end - last.start
    else this.spans.push({ start: this.at, seconds: end - this.at, state, why })
    this.at = end
  }
}

export function simulate(t: Timing, seconds: number): Run {
  const { source, sink, machine, mobile } = t
  const both = source.kind === 'mobile' && sink.kind === 'mobile'
  const run: Run = { seconds, enter: [], arrive: [], clear: [], first: [], second: [], done: [], visits: [], changes: [], arm: [], machine: [], mobile: [], held: 0, queue: 0, battery: [], charges: [], flat: null, stops: [], stopped: null, downs: noDowns() }
  const [arm, box, truck] = [new Log(), new Log(), new Log()]
  const { faults } = t
  const wearOf = (unit: Unit, number = units.indexOf(unit)) => (faults?.[unit] ? new Wear(faults[unit], faults.seed, faults.shift, number) : null)
  const [armWear, boxWear, truckWear] = [wearOf('robot'), wearOf('machine'), wearOf('mobile')]
  const { downs } = run
  // Each conveyor has numbers of its own. On a table nothing runs.
  if (breaks(faults)) {
    const [inn, out] = [source.kind === 'belt' && source.travel > 0 ? wearOf('belt') : null, sink.kind === 'belt' ? wearOf('belt', units.length) : null]
    if (inn) downs.from = runsOn(inn, seconds)
    if (out) downs.to = runsOn(out, seconds)
  }
  /** Writes down a piece of work with the repairs in it. Returns when it is done. */
  const does = (log: Log, who: Broken, from: number, length: number, pauses: readonly Pause[], state: State, why: Why): number => {
    let over = 0
    for (const p of pauses) {
      const start = from + p.at + over
      log.until(start, state, why)
      log.until(start + p.seconds, 'down', 'broken')
      downs[who].push([start, start + p.seconds])
      over += p.seconds
    }
    const end = from + length + over
    log.until(end, state, why)
    return end
  }
  const acts = new Map<string, Marks & { pauses?: Pause[] }>()
  /** A movement of the arm with the repairs that fall into it: everything after one comes that much later. */
  const actFor = (kind: ActKind, n: number): Marks & { pauses?: Pause[] } => {
    if (!armWear) return t.act(kind, n)
    const key = `${kind} ${n}`
    let found = acts.get(key)
    if (!found) {
      const own = t.act(kind, n)
      const pauses = armWear.work(own.seconds)
      const at = (v: number) => pauses.reduce((sum, p) => sum + (p.at < v ? p.seconds : 0), v)
      found = pauses.length
        ? { seconds: at(own.seconds), taken: at(own.taken), lifted: at(own.lifted), clear: at(own.clear), placing: at(own.placing), put: at(own.put), gone: at(own.gone), crosses: own.crosses, pauses }
        : own
      acts.set(key, found)
    }
    return found
  }
  const moves = (at: number, act: Marks & { pauses?: Pause[] }) => {
    if (!act.pauses) return arm.until(at + act.seconds, 'working', 'act')
    does(arm, 'arm', at, act.seconds - act.pauses.reduce((sum, p) => sum + p.seconds, 0), act.pauses, 'working', 'act')
    // It is switched off while somebody repairs it, so its battery stays as it is.
    for (const [a, b] of downs.arm.slice(-act.pauses.length)) batteries?.off(a, b)
  }

  // The belt that brings parts. Parts queue up behind the one at the sensor and all move up together.
  const places = source.kind !== 'belt' ? 0 : source.step > 0 ? Math.floor(source.travel / source.step + 1e-9) + 1 : 1
  const enterBelt = (n: number): number => {
    if (source.kind !== 'belt') return 0
    if (n < run.enter.length) return run.enter[n]
    const wish = n === 0 ? 0 : run.enter[n - 1] + source.interval
    const space = n === 0 ? 0 : late(downs.from, run.enter[n - 1], run.enter[n - 1] + source.step)
    const cleared = n >= places ? (run.clear[n - places] ?? Infinity) : 0
    const full = n >= places ? late(downs.from, cleared, cleared + places * source.step - source.travel) : 0
    const at = Math.max(wish, space, full)
    // Nothing gets onto a belt that stands still.
    run.enter[n] = downAt(downs.from, at)?.[1] ?? at
    return run.enter[n]
  }
  const atSensor = (n: number): number => {
    if (source.kind !== 'belt') return 0
    const from = enterBelt(n)
    const at = Math.max(late(downs.from, from, from + source.travel), n ? late(downs.from, run.clear[n - 1], run.clear[n - 1] + source.step) : 0)
    run.arrive[n] = at
    return at
  }

  // The mobile robot. When it comes back it drives in, unless the arm is in its way just then.
  let back = 0
  let leaving: [number, number] | null = null
  const cell = mobile?.battery
  let [level, seen] = [cell?.start ?? 1, 0]
  if (cell) run.battery.push([0, level])
  const drain = (to: number, rate: number) => {
    if (!cell || to <= seen) return
    level = Math.max(0, level - (to - seen) * rate)
    seen = to
    run.battery.push([to, level])
    if (level === 0) run.flat ??= to
  }
  /** The mobile robot drives, in the cell or outside. Returns when it is there. Its battery stays as it is during a repair. */
  const drives = (from: number, length: number, state: State, why: Why, rate = 0): number => {
    const pauses = truckWear?.work(length) ?? []
    const end = does(truck, 'mobile', from, length, pauses, state, why)
    for (const [a, b] of downs.mobile.slice(downs.mobile.length - pauses.length)) {
      drain(a, rate)
      drain(b, 0)
    }
    drain(end, rate)
    return end
  }
  const visit = (v: number): Visit => {
    if (!run.visits[v]) {
      truck.until(back, 'blocked', 'arm')
      if (cell) drain(back, cell.stand)
      run.visits[v] = { come: back, here: drives(back, mobile!.inn, 'working', 'drive', cell?.inn), go: Infinity, gone: Infinity }
    }
    return run.visits[v]
  }
  /** `ready` is when everything on it is done; until `free` the arm is still in its way. */
  const leave = (v: number, ready: number, free: number) => {
    const { inn: _, out, away } = mobile!
    truck.until(ready, 'waiting', 'cell')
    truck.until(free, 'blocked', 'arm')
    if (cell) drain(free, cell.stand)
    const gone = drives(free, out, 'working', 'drive', cell?.out)
    back = drives(gone, away, 'away', 'outside', cell?.away)
    Object.assign(run.visits[v], { go: free, gone })
    leaving = [free, gone]
    if (!cell || level >= cell.low) return
    // It charges before it comes back, and brings the next parts that much later.
    const end = back + (cell.full - level) / cell.charge
    truck.until(end, 'away', 'charging')
    run.charges.push({ start: back, end })
    ;[back, seen, level] = [end, end, cell.full]
    run.battery.push([end, level])
  }
  /** The first moment from `at` on when a movement does not meet the mobile robot on its way. */
  const past = (at: number, act: Marks): number => {
    if (!mobile || !act.crosses) return at
    const now = run.visits.at(-1)
    if (now && now.go === Infinity) return Math.max(at, now.here)
    if (leaving) at = Math.max(at, leaving[1])
    if (at + act.seconds <= back) return at
    if (at >= back) return Math.max(at, visit(run.visits.length).here)
    // It arrives while the arm crosses its way, so it stands outside until the arm is done.
    back = at + act.seconds
    return at
  }
  const served = (from: number, to: number) => {
    truck.until(from, 'waiting', 'cell')
    truck.until(to, 'working', 'served')
  }

  const takes = mobile && source.kind === 'mobile' ? mobile.count : 1
  const tripOf = (n: number) => Math.floor(n / (mobile?.count ?? 1))
  /** The trip that takes a finished part away. One that brings and takes leaves the last part for the next trip. */
  const tripOut = (n: number) => (both ? tripOf(n + 1) : tripOf(n))
  const spots = sink.kind === 'stack' ? sink.spots : 1

  /** When there is a place for finished part `n`. */
  const placeFor = (n: number): [number, Why] => {
    if (sink.kind === 'belt') return [n ? late(downs.to, goneAt(n - 1), goneAt(n - 1) + sink.step) : 0, 'place']
    if (sink.kind === 'stack') return n && n % spots === 0 ? [run.changes[n / spots - 1].end, 'pallet'] : [0, 'pallet']
    return [visit(tripOut(n)).here, 'mobile']
  }
  const last = (n: number): [number, Marks] => (machine ? [run.second[n], actFor('unload', n)] : [run.first[n], actFor('move', n)])
  const goneAt = (n: number) => {
    const [at, act] = last(n)
    return at + act.gone
  }
  const partFor = (n: number) => (source.kind === 'belt' ? atSensor(n) : visit(tripOf(n)).here)

  /** After a part has been put down for good. */
  const finish = (n: number, at: number, act: Marks) => {
    run.done[n] = at + act.put
    const end = at + act.seconds
    if (sink.kind === 'stack' && n % spots === spots - 1) run.changes.push({ start: end, end: end + sink.change })
    if (sink.kind === 'mobile') {
      served(at + act.placing, at + act.gone)
      if (!both && n % mobile!.count === mobile!.count - 1) leave(tripOf(n), at + act.gone, end)
    }
  }
  const taken = (n: number, at: number, act: Marks) => {
    run.first[n] = at
    if (source.kind === 'belt') run.clear[n] = at + act.clear
    else {
      served(at, at + act.lifted)
      if (n % takes === takes - 1) leave(tripOf(n), at + act.lifted, at + act.seconds)
    }
  }

  const batteries = t.duty && new Batteries(t.duty)
  /**
   * The humanoid goes to the station when its battery is low before the next box could begin. So it
   * never has one in its hands then. False when there is no station, and it stops for good.
   */
  const refresh = (part: number, place: number, why: Why): boolean => {
    while (batteries && batteries.low <= Math.max(arm.at, part, place) + 1e-9) {
      const { trip, way } = t.duty!
      const go = Math.max(arm.at, batteries.low)
      if (go >= seconds) break
      arm.until(Math.min(go, Math.max(arm.at, part)), 'waiting', source.kind === 'belt' ? 'part' : 'mobile')
      arm.until(go, 'blocked', why)
      if (!trip) {
        run.stopped = go
        batteries.finish(go, true)
        arm.until(seconds, 'battery', 'empty')
        return false
      }
      const there = go + trip.there
      if (batteries.empty < there) run.flat ??= batteries.empty
      const { begin, end } = batteries.serve(there)
      arm.until(there, 'battery', 'toStation')
      arm.until(begin, 'battery', 'spare')
      arm.until(end, 'battery', way === 'swap' ? 'swap' : 'charging')
      arm.until(end + trip.back, 'battery', 'fromStation')
      run.stops.push({ go, there, begin, end, back: end + trip.back })
    }
    return true
  }
  if (t.lead) {
    const pauses = armWear?.work(t.lead) ?? []
    does(arm, 'arm', 0, t.lead, pauses, 'working', 'come')
    for (const [a, b] of downs.arm) batteries?.off(a, b)
  }

  for (let n = 0; arm.at < seconds; n++) {
    if (!machine) {
      const act = actFor('move', n)
      const [place, why] = placeFor(n)
      if (!refresh(partFor(n), place, why)) break
      const there = Math.max(arm.at, partFor(n))
      const ready = Math.max(there, place)
      const at = past(ready, act)
      arm.until(Math.min(there, seconds), 'waiting', source.kind === 'belt' ? 'part' : 'mobile')
      arm.until(Math.min(ready, seconds), 'blocked', why)
      arm.until(Math.min(at, seconds), 'waiting', 'crossing')
      if (at >= seconds) break
      taken(n, at, act)
      finish(n, at, act)
      moves(at, act)
      continue
    }
    if (n > 0) {
      const act = actFor('unload', n - 1)
      const open = box.at
      const there = Math.max(arm.at, open)
      const [place, why] = placeFor(n - 1)
      const ready = Math.max(there, place)
      const at = past(ready, act)
      arm.until(Math.min(there, seconds), 'waiting', 'machine')
      arm.until(Math.min(ready, seconds), 'blocked', why)
      arm.until(Math.min(at, seconds), 'waiting', 'crossing')
      if (at >= seconds) break
      run.second[n - 1] = at
      box.until(at + act.lifted, 'blocked', 'unload')
      finish(n - 1, at, act)
      moves(at, act)
    }
    const act = actFor('load', n)
    const there = Math.max(arm.at, partFor(n))
    const at = past(there, act)
    arm.until(Math.min(there, seconds), 'waiting', source.kind === 'belt' ? 'part' : 'mobile')
    arm.until(Math.min(at, seconds), 'waiting', 'crossing')
    if (at >= seconds) break
    taken(n, at, act)
    moves(at, act)
    // The arm is out, so the door may close. It opens again as soon as the machine is done.
    box.until(at + act.seconds, 'waiting', 'part')
    for (const [length, why] of [[machine.door, 'closing'], [machine.run, 'run'], [machine.door, 'opening']] as const) does(box, 'machine', box.at, length, boxWear?.work(length) ?? [], 'working', why)
  }

  // Parts that come after the last one the arm took.
  if (source.kind === 'belt') {
    while ((run.enter.at(-1) ?? 0) < seconds) {
      const n = run.enter.length
      if (n > 0 && n >= places && run.clear[n - places] === undefined) break
      enterBelt(n)
    }
    const { interval, step, travel } = source
    run.enter.forEach((e, n) => n && e < seconds && (run.held += e - Math.max(run.enter[n - 1] + interval, late(downs.from, run.enter[n - 1], run.enter[n - 1] + step))))
    const stuck = run.enter.length ? run.enter.at(-1)! + interval : 0
    if (run.enter.length >= places && run.enter.at(-1)! < seconds && stuck < seconds) run.held += seconds - stuck
    // The queue is longest just before the arm takes a part away.
    const waiting = (at: number, n: number) => {
      let k = 0
      while (run.enter[n + k] !== undefined && late(downs.from, run.enter[n + k], run.enter[n + k] + travel - k * step) <= at + 1e-9 && k < places) k++
      return k
    }
    run.clear.forEach((at, n) => (run.queue = Math.max(run.queue, waiting(Math.min(at, seconds), n))))
    run.queue = Math.max(run.queue, waiting(seconds, run.clear.length))
  }
  if (machine) box.until(seconds, box.spans.at(-1)?.why === 'opening' ? 'blocked' : 'waiting', box.spans.at(-1)?.why === 'opening' ? 'unload' : 'part')
  if (mobile) truck.until(seconds, 'waiting', 'cell')
  if (cell) drain(seconds, cell.stand)
  if (batteries) {
    batteries.finish(seconds)
    run.battery = batteries.curve
    // The way of a last box can be longer than what is left. That can only be with a very low level.
    if (run.stopped === null && batteries.empty < seconds) run.flat ??= batteries.empty
  }
  for (const who of Object.keys(downs) as Broken[]) downs[who] = downs[who].filter(([a]) => a < seconds)
  Object.assign(run, { arm: cut(arm.spans, seconds), machine: machine ? cut(box.spans, seconds) : [], mobile: mobile ? cut(truck.spans, seconds) : [] })
  return run
}

/** Leaves out what happens after the end of the run. */
const cut = (spans: Span[], end: number): Span[] =>
  spans.filter((s) => s.start < end - 1e-9).map((s) => (s.start + s.seconds > end ? { ...s, seconds: end - s.start } : s))

export type Shares = Record<State, number>
export const sharesOf = (spans: readonly Span[], seconds: number): Shares => {
  const out: Shares = { working: 0, waiting: 0, blocked: 0, away: 0, battery: 0, down: 0 }
  for (const s of spans) out[s.state] += s.seconds / seconds
  return out
}
/** Share of the time that someone spends for one reason. */
export const shareOf = (spans: readonly Span[], seconds: number, ...whys: Why[]) =>
  spans.reduce((sum, s) => sum + (whys.includes(s.why) ? s.seconds : 0), 0) / seconds

/** What somebody waits for when it waits for this reason. */
const waitsOn: Partial<Record<Why, Broken>> = { part: 'from', place: 'to', machine: 'machine', door: 'machine', mobile: 'mobile', crossing: 'mobile' }
/** Seconds of a wait in which the unit that it waits for is being repaired. */
export function brokenWait({ downs }: Run, { start, seconds, why }: Span): number {
  const on = waitsOn[why]
  return on ? shared(downs[on], start, start + seconds) : 0
}

export interface Outcome {
  /** Parts put down for good in the whole run, and how many that is in an hour. */
  parts: number
  perHour: number
  /** Seconds from one finished part to the next, on average, once the line is going. Null with fewer than two parts. */
  cycle: number | null
  /** Seconds until the first part is finished. */
  first: number | null
  arm: Shares
  machine: Shares | null
  mobile: Shares | null
}
export function outcomeOf(run: Run): Outcome {
  const done = run.done.filter((d) => d <= run.seconds)
  const share = (spans: Span[]) => (spans.length ? sharesOf(spans, run.seconds) : null)
  return {
    parts: done.length,
    perHour: (done.length * 3600) / run.seconds,
    cycle: done.length > 1 ? (done.at(-1)! - done[0]) / (done.length - 1) : null,
    first: done[0] ?? null,
    arm: sharesOf(run.arm, run.seconds),
    machine: share(run.machine),
    mobile: share(run.mobile),
  }
}

export interface BatteryUse {
  /** Shares of a full battery. */
  lowest: number
  end: number
  charges: number
  /** Seconds at the charger within the run. */
  charging: number
  flat: number | null
}
export function batteryOf(run: Run): BatteryUse | null {
  if (!run.battery.length) return null
  const inside = run.battery.filter(([t]) => t <= run.seconds)
  const end = batteryAt(run, run.seconds)
  const began = run.charges.filter((c) => c.start < run.seconds)
  return {
    lowest: Math.min(end, ...inside.map(([, v]) => v)), end, charges: began.length,
    charging: began.reduce((sum, c) => sum + Math.min(run.seconds, c.end) - c.start, 0),
    flat: run.flat !== null && run.flat <= run.seconds ? run.flat : null,
  }
}
export interface DutyUse {
  /** How often it went to the station, and how full the battery was at the end and at its lowest. */
  stops: number
  lowest: number
  end: number
  /** Seconds that the battery costs in all, and of them: walking there and back, and waiting for a battery that is charged. */
  lost: number
  walked: number
  waited: number
  flat: number | null
  /** When it stopped for good, because there is no station. */
  stopped: number | null
}
/** What the battery of a humanoid costs in a run, or null when nobody has one. */
export function dutyUse(run: Run): DutyUse | null {
  if (!run.battery.length || run.mobile.length) return null
  const sum = (...whys: Why[]) => shareOf(run.arm, run.seconds, ...whys) * run.seconds
  const end = batteryAt(run, run.seconds)
  return {
    stops: run.stops.filter((s) => s.go < run.seconds).length,
    lowest: Math.min(end, ...run.battery.filter(([t]) => t <= run.seconds).map(([, v]) => v)), end,
    lost: sum('toStation', 'fromStation', 'spare', 'swap', 'charging', 'empty'), walked: sum('toStation', 'fromStation'), waited: sum('spare'),
    flat: run.flat !== null && run.flat <= run.seconds ? run.flat : null, stopped: run.stopped,
  }
}
export function batteryAt({ battery }: Run, time: number): number {
  let [low, high] = [0, battery.length - 1]
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (battery[mid][0] <= time) low = mid
    else high = mid - 1
  }
  const [[t0, a], [t1, b]] = [battery[low], battery[Math.min(battery.length - 1, low + 1)]]
  return t1 > t0 ? a + (b - a) * Math.min(1, (time - t0) / (t1 - t0)) : a
}

/** The part of the line that sets the pace. */
export type Culprit = 'machine' | 'belt' | 'arm' | 'mobile' | 'change' | 'battery'
export interface Bottleneck {
  who: Culprit
  /** More parts per hour if this one alone were 10 % quicker, and the same for everyone else. */
  gain: number
  others: { who: Culprit; gain: number }[]
}

const quicker: Record<Culprit, (t: Timing, k: number) => Timing | null> = {
  machine: (t, k) => t.machine && { ...t, machine: { run: t.machine.run * k, door: t.machine.door * k } },
  belt: (t, k) => (t.source.kind === 'belt' ? { ...t, source: { ...t.source, interval: t.source.interval * k } } : null),
  arm: (t, k) => ({
    ...t,
    act: (kind, n) => {
      const a = t.act(kind, n)
      return { seconds: a.seconds * k, taken: a.taken * k, lifted: a.lifted * k, clear: a.clear * k, placing: a.placing * k, put: a.put * k, gone: a.gone * k, crosses: a.crosses }
    },
  }),
  mobile: (t, k) => t.mobile && { ...t, mobile: { ...t.mobile, inn: t.mobile.inn * k, out: t.mobile.out * k, away: t.mobile.away * k } },
  change: (t, k) => (t.sink.kind === 'stack' ? { ...t, sink: { ...t.sink, change: t.sink.change * k } } : null),
  // The walk, the swap and the charging are quicker. The battery lasts as long as before.
  battery: ({ duty, ...t }, k) => duty?.trip ? { ...t, duty: { ...duty, swap: duty.swap * k, fill: duty.fill * k, trip: { there: duty.trip.there * k, back: duty.trip.back * k } } } : null,
}
const TRIAL = 0.9
/** Parts per hour once the line is going, from a run long enough for the start not to matter. */
const pace = ({ mobile, ...rest }: Timing) => {
  // Charging comes a few times a day only, and a breakdown by chance, so both would blur the comparison.
  const t: Timing = { ...rest, faults: undefined, mobile: mobile && { ...mobile, battery: undefined } }
  const { cycle } = outcomeOf(simulate(t, 100 * 3600))
  return cycle ? 3600 / cycle : 0
}
/** Tries everyone 10 % quicker. The bottleneck is the one where that helps most. */
export function bottleneckOf(t: Timing): Bottleneck {
  const now = pace(t)
  const all = (Object.keys(quicker) as Culprit[]).flatMap((who) => {
    const other = quicker[who](t, TRIAL)
    return other ? [{ who, gain: Math.max(0, pace(other) - now) }] : []
  })
  all.sort((a, b) => b.gain - a.gain)
  return { ...all[0], others: all.slice(1) }
}
