/** Cells as JSON: what gets saved in the browser and what "Export" writes. */
import { usualBattery } from './battery.ts'
import { clamp } from '../kinematics/math.ts'
import { models, robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import type { ArmState, Place } from './check.ts'
import type { Task } from './fit.ts'
import { MAX_MOVES, validMoves } from './job.ts'
import type { Job, Move } from './job.ts'
import { WALK_SPEED } from '../robots/humanoidCatalog.ts'
import { WEIGHT_RANGE, humanoidOf, isHumanoid, isSole, kindIds, kinds, makes, nextId, presets, surfaces, wrapTurn } from './items.ts'
import type { Item, Kind, Make } from './items.ts'
import { readCost } from './costFields.ts'
import type { Cost } from './costFields.ts'
import { RANGE } from './line.ts'
import { FAULT_RANGE, units, usualFault } from './faults.ts'
import { POWER_RANGE, usualPower } from './power.ts'
import type { Line } from './line.ts'
import { FLOOR, settleLoose } from './place.ts'
import { MAX_POINTS, MAX_WAIT, START, nextPointId, stopWords } from './route.ts'
import type { Point, Route, Stop, StopKind } from './route.ts'

export interface Cell {
  name: string
  robot: ArmState & Place
  items: Item[]
  /** The question last asked in "Which robot fits?". */
  task?: Task | null
  /** What the arm was taught. Files from before that have none. */
  job?: Job
  /** The path of the mobile robot. Files from before that have none. */
  route?: Route
  /** How the cell produces parts. Files from before that have none. */
  line?: Line
  /** What the work costs, as far as somebody typed it in. Files from before that have none. */
  cost?: Cost
}

const FORMAT = 'robot-cell-studio'
const VERSION = 1
const MAX_ITEMS = 300
export const MAX_FILE = 2_000_000

/** Lengths are metres, weights kilograms and `turn` is degrees; joint angles are radians. */
export const writeCell = (cell: Cell) => JSON.stringify({ format: FORMAT, version: VERSION, ...cell }, null, 2)

/** `lost` counts steps and path points that did not match the cell, `dropped` mobile robots, humanoids and battery stations after the first. */
export type ReadResult = { ok: true; cell: Cell; lost: number; dropped: number } | { ok: false; message: string }

/** Thrown inside the reader only; its text is meant for the user. */
class Problem extends Error {}

type Fields = Record<string, unknown>
const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v)

function numberIn(v: unknown, low: number, high: number, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Problem(`${what} is missing or is not a number.`)
  if (v < low || v > high) throw new Problem(`${what} is ${v}, but it must be between ${low} and ${high}.`)
  return v
}

function readRobot(v: unknown): Cell['robot'] {
  if (!isFields(v)) throw new Problem('The robot is missing.')
  if (!robotIds.includes(v.model as RobotId)) {
    throw new Problem(`It uses a robot this app does not have: "${String(v.model).slice(0, 40)}".`)
  }
  const model = v.model as RobotId
  const { joints } = models[model]
  if (!Array.isArray(v.joints) || v.joints.length !== joints.length) {
    throw new Problem(`The robot needs ${joints.length} joint angles.`)
  }
  // Cells without a word about it have the 2F-85.
  if (v.hand !== undefined && v.hand !== 'vacuum') throw new Problem(`It uses a gripper this app does not have: "${String(v.hand).slice(0, 40)}".`)
  return {
    model,
    gripper: v.gripper !== false,
    ...(v.hand === 'vacuum' && { hand: 'vacuum' as const }),
    closed: v.closed === true && v.hand === undefined,
    joints: v.joints.map((q, i) => clamp(numberIn(q, -100, 100, `Joint ${i + 1}`), joints[i].min, joints[i].max)),
    x: numberIn(v.x, -FLOOR, FLOOR, 'The robot position X'),
    y: numberIn(v.y, -FLOOR, FLOOR, 'The robot position Y'),
    turn: wrapTurn(numberIn(v.turn, -3600, 3600, 'The robot rotation')),
  }
}

function readItem(v: unknown, n: number, before: Item[]): Item {
  const at = `Object ${n + 1}`
  if (!isFields(v)) throw new Problem(`${at} is not readable.`)
  if (!kindIds.includes(v.kind as Kind)) {
    throw new Problem(`${at} is of a type this app does not know: "${String(v.kind).slice(0, 40)}".`)
  }
  const kind = v.kind as Kind
  const { range, size, label } = kinds[kind]
  const what = `${at} (${label.toLowerCase()})`
  if (range && (!Array.isArray(v.size) || v.size.length !== 3)) throw new Problem(`${what} needs a width, depth and height.`)
  const own = typeof v.id === 'string' && new RegExp(`^${kind}-[1-9]\\d{0,4}$`).test(v.id) && !before.some((i) => i.id === v.id)
  return {
    id: own ? (v.id as string) : nextId(kind, before),
    kind,
    x: numberIn(v.x, -FLOOR, FLOOR, `${what}: position X`),
    y: numberIn(v.y, -FLOOR, FLOOR, `${what}: position Y`),
    z: numberIn(v.z ?? 0, 0, 10, `${what}: height above the floor`),
    turn: wrapTurn(numberIn(v.turn, -3600, 3600, `${what}: rotation`)),
    size: range
      ? ((v.size as unknown[]).map((s, k) =>
          numberIn(s, range[0][k], range[1][k], `${what}: ${['width', 'depth', 'height'][k]}`),
        ) as Item['size'])
      : [...size],
    // Files from before parts had a weight count as a small carton.
    ...(kind === 'box' && {
      weight: v.weight === undefined ? presets.carton.weight : numberIn(v.weight, ...WEIGHT_RANGE, `${what}: weight`),
      make: makes.includes(v.make as Make) ? (v.make as Make) : 'carton',
    }),
    ...(isHumanoid(kind) && v.pace !== undefined && { pace: numberIn(v.pace, ...WALK_SPEED.range, `${what}: walking speed`) }),
  }
}

/** The task is only a convenience, so one that does not match the cell is left out. */
function readTask(v: unknown, items: Item[]): Task | null {
  if (!isFields(v)) return null
  const part = items.find((i) => i.id === v.part && i.kind === 'box')
  const to = items.find((i) => i.id === v.to && i !== part && surfaces(i).length > 0)
  if (!part) return null
  const at = (n: unknown) => (typeof n === 'number' && Math.abs(n) <= FLOOR ? n : 0)
  return { part: part.id, to: to?.id ?? null, x: at(v.x), y: at(v.y) }
}

/** The taught moves. One without its part or destination is left out, because it could not be played. */
function readJob(v: unknown, items: Item[]): { job: Job; lost: number } {
  const list = isFields(v) && Array.isArray(v.moves) ? v.moves : []
  const at = (n: unknown) => (typeof n === 'number' && Math.abs(n) <= FLOOR ? n : 0)
  const moves = list.slice(0, MAX_MOVES).flatMap((m): Move[] =>
    isFields(m) && typeof m.part === 'string' && typeof m.to === 'string' && (m.by === undefined || m.by === 'humanoid')
      ? [{ part: m.part, to: m.to, x: at(m.x), y: at(m.y), turn: m.turn === 90 ? 90 : 0, ...(typeof m.at === 'string' && { at: m.at }), ...(m.by === 'humanoid' && { by: 'humanoid' as const }) }]
      : [],
  )
  const good = validMoves(moves, items)
  return { job: { moves: good }, lost: list.length - good.length }
}

function readStop(v: unknown): Stop | undefined {
  if (!isFields(v) || !Object.hasOwn(stopWords, String(v.kind))) return undefined
  const seconds = typeof v.seconds === 'number' && Number.isFinite(v.seconds) ? clamp(v.seconds, 0, MAX_WAIT) : 0
  return { kind: v.kind as StopKind, seconds, ...(v.marker === true && v.kind !== 'wait' && { marker: true as const }) }
}

/** The path of the mobile robot. Points that cannot be read are left out, and so is a path without a robot. */
function readRoute(v: unknown, items: Item[]): { route?: Route; lost: number } {
  if (!isFields(v) || !Array.isArray(v.points)) return { lost: 0 }
  if (!items.some((i) => i.kind === 'mir')) return { lost: v.points.length }
  const points: Point[] = []
  for (const p of v.points.slice(0, MAX_POINTS)) {
    if (!isFields(p) || ![p.x, p.y].every((n) => typeof n === 'number' && Math.abs(n) <= FLOOR)) continue
    const own = typeof p.id === 'string' && /^p[1-9]\d{0,4}$/.test(p.id) && !points.some((o) => o.id === p.id)
    const stop = readStop(p.stop)
    points.push({ id: own ? (p.id as string) : nextPointId([...points, ...(v.points.filter(isFields) as unknown as Point[])]), x: p.x as number, y: p.y as number, ...(stop && { stop }) })
  }
  const start = readStop(v.start)
  const lost = v.points.length - points.length
  return points.length || start ? { route: { ...(start && { start }), points }, lost } : { lost }
}

/** The production setup. A number that cannot be read gets its usual value, so a small mistake does not cost all of it. */
function readLine(v: unknown): Line | undefined {
  if (!isFields(v) || typeof v.from !== 'string' || typeof v.to !== 'string') return undefined
  const part = isFields(v.part) ? v.part : {}
  const make = makes.includes(part.make as Make) ? (part.make as Make) : 'carton'
  const [low, high] = kinds.box.range!
  const own = Array.isArray(part.size) && part.size.length === 3 && part.size.every((s, k) => typeof s === 'number' && s >= low[k] && s <= high[k])
  const num = (from: unknown, key: string, [min, max]: readonly [number, number], usual: number, whole = false) => {
    const n = isFields(from) && typeof from[key] === 'number' && Number.isFinite(from[key]) ? clamp(from[key], min, max) : usual
    return whole ? Math.round(n) : n
  }
  return {
    ...(v.by === 'humanoid' && { by: 'humanoid' as const }),
    from: v.from,
    machine: typeof v.machine === 'string' ? v.machine : null,
    to: v.to,
    part: { make, size: (own ? [...(part.size as number[])] : [...presets[make].size]) as Item['size'], weight: num(part, 'weight', WEIGHT_RANGE, presets[make].weight) },
    belt: { speed: num(v.belt, 'speed', RANGE.speed, 0.2), interval: num(v.belt, 'interval', RANGE.interval, 60) },
    machining: num(v, 'machining', RANGE.machining, 45),
    pace: num(v, 'pace', RANGE.pace, 0.5),
    stack: { columns: num(v.stack, 'columns', RANGE.grid, 4, true), rows: num(v.stack, 'rows', RANGE.grid, 3, true), layers: num(v.stack, 'layers', RANGE.layers, 1, true) },
    change: num(v, 'change', RANGE.change, 60),
    trip: { count: num(v.trip, 'count', RANGE.count, 4, true), away: num(v.trip, 'away', RANGE.away, 60) },
    battery: readBattery(v.battery, num),
    ...(isFields(v.power) && { power: readPower(v.power, num) }),
    hours: num(v, 'hours', RANGE.hours, 8),
    ...readFaults(v.faults, num),
    ...(num(v, 'scrap', RANGE.scrap, 0) > 0 && { scrap: num(v, 'scrap', RANGE.scrap, 0) }),
  }
}
/** Breakdowns. A unit that is not there, or cannot be read, never breaks down. */
function readFaults(v: unknown, num: Num): Pick<Line, 'faults'> {
  if (!isFields(v)) return {}
  const { between, repair, seed, shift } = FAULT_RANGE
  const own = units.flatMap((u) => (isFields(v[u]) ? [[u, { between: num(v[u], 'between', between, usualFault.between), repair: num(v[u], 'repair', repair, usualFault.repair) }]] : []))
  return own.length ? { faults: { seed: num(v, 'seed', seed, 1, true), shift: num(v, 'shift', shift, 1, true), ...Object.fromEntries(own) } } : {}
}
type Num = (from: unknown, key: string, range: readonly [number, number], usual: number, whole?: boolean) => number
function readPower(v: Fields, num: Num): Line['power'] {
  const { low, swap, charge, count } = POWER_RANGE
  return {
    way: v.way === 'charge' ? 'charge' : 'swap', low: num(v, 'low', low, usualPower.low), swap: num(v, 'swap', swap, usualPower.swap),
    charge: num(v, 'charge', charge, usualPower.charge), count: num(v, 'count', count, usualPower.count, true),
  }
}
function readBattery(v: unknown, num: Num): Line['battery'] {
  const low = num(v, 'low', RANGE.low, usualBattery.low)
  return { start: num(v, 'start', RANGE.battery, usualBattery.start), low, full: Math.max(low + 0.05, num(v, 'full', RANGE.battery, usualBattery.full)) }
}

/** One mobile robot, one humanoid and one battery station for now. A file with more keeps the first of each. */
function oneOfEach(items: Item[]): Item[] {
  const [mobile, humanoid, station] = [items.find((i) => i.kind === 'mir'), humanoidOf(items), items.find((i) => i.kind === 'battery')]
  return items.filter((i) => !isSole(i.kind) || i === mobile || i === humanoid || i === station)
}

/** Reads a cell. It never throws: a bad file gives a message for the user instead. */
export function readCell(text: string): ReadResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, message: 'This file is not valid JSON. It may be damaged or only partly downloaded.' }
  }
  try {
    if (!isFields(data) || data.format !== FORMAT) {
      throw new Problem('This is not a cell file from Robot Cell Studio.')
    }
    if (typeof data.version !== 'number') throw new Problem('The file does not say which version it is.')
    if (data.version > VERSION) throw new Problem('This file comes from a newer version of the app.')
    if (!Array.isArray(data.items)) throw new Problem('The list of objects is missing.')
    if (data.items.length > MAX_ITEMS) throw new Problem(`It has more than ${MAX_ITEMS} objects.`)
    const all: Item[] = []
    data.items.forEach((v, n) => all.push(readItem(v, n, all)))
    const items = oneOfEach(all)
    const { job, lost } = readJob(data.job, items)
    const { route, lost: gone } = readRoute(data.route, items)
    // A move whose station is gone finds another one by itself.
    const known = new Set([...(route?.start ? [START] : []), ...(route?.points.flatMap((p) => (p.stop ? p.id : [])) ?? [])])
    const line = readLine(data.line)
    const cost = readCost(data.cost)
    const moves = job.moves.map(({ at, ...m }): Move => (at && known.has(at) ? { ...m, at } : m))
    return {
      ok: true,
      lost: lost + gone,
      dropped: all.length - items.length,
      cell: {
        name: typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 60) : 'My cell',
        robot: readRobot(data.robot),
        items: settleLoose(items),
        task: readTask(data.task, items),
        job: { moves },
        ...(route && { route }),
        ...(line && { line }),
        ...(cost && { cost }),
      },
    }
  } catch (e) {
    if (e instanceof Problem) return { ok: false, message: e.message }
    throw e
  }
}

export const fileName = (name: string) =>
  `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cell'}.json`

