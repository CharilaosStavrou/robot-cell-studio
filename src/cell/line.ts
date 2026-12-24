/**
 * A production line in one cell: parts come in on a conveyor or on the mobile robot, may go
 * through a machine, and leave on a conveyor, a pallet, a table or the mobile robot. The arm
 * does every step in between.
 */
import { usualBattery } from './battery.ts'
import type { BatterySetup } from './battery.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { Place } from './check.ts'
import { gripSides } from './fit.ts'
import { HOOD, halfExtent, itemName, presets, toItem } from './items.ts'
import type { Item, Make } from './items.ts'
import { gridRoom, gridShape } from './job.ts'
import { ridersOf } from './place.ts'
import { nodesOf } from './route.ts'
import type { Route } from './route.ts'

export interface LinePart {
  make: Make
  size: Vec3
  weight: number
}
export interface Line {
  /** A conveyor or the mobile robot. */
  from: string
  machine: string | null
  /** A conveyor, a pallet, a table or the mobile robot. */
  to: string
  part: LinePart
  /** Metres per second, and seconds from one part to the next. */
  belt: { speed: number; interval: number }
  /** Seconds the machine works on one part, with its door closed. */
  machining: number
  /** Share of the joint speed in the data sheet. */
  pace: number
  /** How parts are set down on a pallet or a table. */
  stack: { columns: number; rows: number; layers: number }
  /** Seconds until a full pallet has been replaced by an empty one. */
  change: number
  /** Parts the mobile robot brings or takes per trip, and its seconds outside the cell. */
  trip: { count: number; away: number }
  /** The battery of the mobile robot. */
  battery: BatterySetup
  /** How long to run. */
  hours: number
}

export const RANGE = {
  speed: [0.05, 1], interval: [1, 3600], machining: [1, 7200], pace: [0.1, 1], change: [0, 3600],
  count: [1, 40], away: [0, 7200], hours: [0.1, 24], grid: [1, 20], layers: [1, 8], battery: [0.1, 1], low: [0.05, 0.8],
} as const satisfies Record<string, readonly [number, number]>

/** Nobody publishes how fast the door of a machine that does not exist is. This is our choice. */
export const DOOR_SECONDS = 2
/** Metres between two parts in a queue on the belt. */
export const BELT_GAP = 0.04
/** Metres between a part and the end of the belt it stops at. */
const BELT_END = 0.06

type Role = 'from' | 'machine' | 'to'
export const roles: Record<Role, readonly Item['kind'][]> = {
  from: ['conveyor', 'mir'],
  machine: ['cnc'],
  to: ['conveyor', 'pallet', 'table', 'mir'],
}
export const canBe = (role: Role, item: Item) => roles[role].includes(item.kind)

const steel: LinePart = { make: 'metal', size: [...presets.metal.size], weight: presets.metal.weight }
const carton: LinePart = { make: 'carton', size: [...presets.carton.size], weight: presets.carton.weight }

/** The point of the path where the arm works on the mobile robot: the first stop for loading or unloading. */
export const stationOf = (mir: Item, route: Route | undefined) =>
  route ? nodesOf(mir, route).findIndex((n) => n.stop && n.stop.kind !== 'wait') : -1

/** The rows and columns that suit a surface, for about a dozen parts in a layer. */
export function guessStack(part: LinePart, to: Item): Line['stack'] {
  const { columns, rows } = gridShape(12, gridRoom(part, to))
  return { columns, rows, layers: part.make === 'carton' ? 2 : 1 }
}

/** A setup that makes sense for what stands in the cell, or null when something is missing. */
export function guessLine(items: readonly Item[], place: Place, route?: Route): Line | null {
  const near = (role: Role, not: (string | null)[] = []) =>
    items
      .filter((i) => canBe(role, i) && !not.includes(i.id) && (i.kind !== 'mir' || stationOf(i, route) >= 0))
      .sort((a, b) => roles[role].indexOf(a.kind) - roles[role].indexOf(b.kind) || away(a, place) - away(b, place))[0]
  const machine = near('machine') ?? null
  const from = near('from')
  if (!from) return null
  const to = near('to', [from.id]) ?? (machine && from.kind === 'mir' ? from : undefined)
  if (!to) return null
  const box = items.find((i) => i.kind === 'box' && ridersOf(from.id, items).has(i.id))
  const part = machine ? steel : box ? { make: box.make ?? 'carton', size: [...box.size] as Vec3, weight: box.weight ?? carton.weight } : carton
  return {
    from: from.id, machine: machine?.id ?? null, to: to.id, part,
    belt: { speed: 0.2, interval: machine ? 60 : 10 }, machining: 45, pace: 0.5,
    stack: to.kind === 'conveyor' || to.kind === 'mir' ? { columns: 4, rows: 3, layers: 1 } : guessStack(part, to),
    change: 60, trip: { count: 4, away: 60 }, battery: { ...usualBattery }, hours: 8,
  }
}
const away = (i: Item, place: Place) => Math.hypot(i.x - place.x, i.y - place.y)

/** What stops this setup from working at all, in words for the user, or null. */
export function lineProblem(line: Line, items: readonly Item[], route?: Route): { why: string; blocker: string | null } | null {
  const [from, to] = [line.from, line.to].map((id) => items.find((i) => i.id === id))
  const machine = line.machine === null ? null : items.find((i) => i.id === line.machine)
  const no = (why: string, blocker: string | null = null) => ({ why, blocker })
  if (!from || !canBe('from', from)) return no('Choose where the parts come from: a conveyor or the MiR250.')
  if (!to || !canBe('to', to)) return no('Choose where the parts go: a conveyor, a pallet, a table or the MiR250.')
  if (machine === undefined || (machine && !canBe('machine', machine))) return no('Choose a machine, or none.')
  if (from === to && from.kind !== 'mir') return no(`Parts cannot come from ${itemName(from)} and go back to it. Add a second conveyor or a pallet.`, from.id)
  if (from === to && !machine) return no('Without a machine, the arm would only put parts back where it took them. Choose a machine or another destination.')
  const mir = [from, to].find((i) => i.kind === 'mir')
  if (mir && stationOf(mir, route) < 0) return no('The MiR250 needs a path with a station where the arm works. Draw it under "Mobile robot" and choose "Load" or "Unload" at one point.', mir.id)
  if (mir && !route?.points.length) return no('The MiR250 needs a path into the cell and out again.', mir.id)
  return null
}

/** The turn on a belt that puts the side the fingers close on across it. */
const beltTurn = (part: LinePart) => (gripSides(part)[0] === 1 ? 0 : 90)
/** Length of a part along the belt. */
export const beltLength = (part: LinePart) => halfExtent(beltTurn(part), part.size[0], part.size[1])[0] * 2

export interface Spot {
  to: string
  x: number
  y: number
  turn: number
}
/** Where a part stops on a belt, or is put on it: the point closest to the arm. */
export function beltSpot(belt: Item, part: LinePart, place: Place): Spot {
  const room = Math.max(0, belt.size[0] / 2 - BELT_END - beltLength(part) / 2)
  const [x] = toItem(belt, place.x, place.y)
  return { to: belt.id, x: Math.min(room, Math.max(-room, x)), y: 0, turn: beltTurn(part) }
}

/** Belts of a line get a tunnel at the end that is outside, when they are long enough to have one. */
function dressed(line: Line, items: readonly Item[], place: Place): Item[] {
  return items.map((i) => {
    if (i.id === line.machine) return { ...i, door: 1 }
    if (i.kind !== 'conveyor' || (i.id !== line.from && i.id !== line.to)) return i
    const { x } = beltSpot(i, line.part, place)
    const end = i.id === line.from ? 'in' : 'out'
    const room = end === 'in' ? x + i.size[0] / 2 : i.size[0] / 2 - x
    if (room < HOOD.length + beltLength(line.part) + 0.12) return i
    return { ...i, hood: { end, height: line.part.size[2] + 0.1 } }
  })
}

/** The cell as production finds it: boxes that stood on the stations are out of the way. */
export function lineBase(line: Line, items: readonly Item[], place: Place): Item[] {
  const gone = new Set([line.from, line.machine, line.to].flatMap((id) => (id ? [...ridersOf(id, items)] : [])))
  // A pallet may itself stand on something, but what stands on a station is a part.
  const kept = items.filter((i) => !(gone.has(i.id) && i.id !== line.to && i.id !== line.from))
  return dressed(line, kept, place)
}
export const clearedBoxes = (line: Line, items: readonly Item[]) =>
  items.length - lineBase(line, items, { x: 0, y: 0, turn: 0 }).length

export const isStation = (line: Line, id: string) => id === line.from || id === line.machine || id === line.to
