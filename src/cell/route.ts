/** The path of the mobile robot: points on the floor, and what happens at some of them. */
import { surfaces, toCell, toItem, wrapTurn, weightOf, itemName, halfExtent } from './items.ts'
import type { Item } from './items.ts'
import { itemsAfter } from './job.ts'
import type { Move } from './job.ts'
import { mirSpecs } from '../robots/catalog.ts'
import { kg } from './load.ts'
import { ridersOf } from './place.ts'

export type StopKind = 'load' | 'unload' | 'wait'
export interface Stop {
  kind: StopKind
  /** How long to stand here. Where the arm works, the robot stays until the arm is done instead. */
  seconds: number
  /** Docks to a VL-marker, so that it stands within millimetres. */
  marker?: true
}
export interface Point {
  id: string
  x: number
  y: number
  stop?: Stop
}
/** The path starts where the robot stands, so only the points after that are kept here. */
export interface Route {
  start?: Stop
  points: Point[]
}
export const START = 'start'
export const MAX_POINTS = 40
export const MAX_WAIT = 600
export const stopWords: Record<StopKind, { label: string; text: string }> = {
  load: { label: 'Load here', text: 'The robot stands still while parts are put on it.' },
  unload: { label: 'Unload here', text: 'The robot stands still while parts are taken off.' },
  wait: { label: 'Wait', text: 'The robot stands still for a set time.' },
}

export const mirOf = (items: readonly Item[]) => items.find((i) => i.kind === 'mir')
/** All points in order, the start included. */
export const nodesOf = (mir: Item, route: Route): Point[] => [{ id: START, x: mir.x, y: mir.y, stop: route.start }, ...route.points]
export const pointName = (index: number) => (index === 0 ? 'the start' : `point ${index}`)
export function nextPointId(points: readonly Point[]): string {
  let n = 1
  while (points.some((p) => p.id === `p${n}`)) n++
  return `p${n}`
}

/** The route with another stop at one of its points. */
export function withStop(route: Route, id: string, stop: Stop | undefined): Route {
  if (id === START) return { points: route.points, ...(stop && { start: stop }) }
  return {
    ...route,
    points: route.points.map(({ stop: _, ...p }) => (p.id === id ? { ...p, ...(stop && { stop }) } : { ...p, ...(_ && { stop: _ }) })),
  }
}

/** What a move has to do with the mobile robot, and the index of the point where it happens. */
export interface Link {
  uses: StopKind | null
  /** Minus one when it happens at no point of the path. */
  at: number
}
/**
 * Joins the moves of the arm to stations. A move that was linked by hand keeps its station.
 * One that puts a part on the mobile robot or takes one off goes to the first station made for that.
 */
export function linkMoves(items: readonly Item[], moves: readonly Move[], route: Route): Link[] {
  const mir = mirOf(items)
  if (!mir) return moves.map(() => ({ uses: null, at: -1 }))
  const nodes = nodesOf(mir, route)
  let world = items as Item[]
  let from = 0
  return moves.map((m): Link => {
    const riders = ridersOf(mir.id, world)
    const uses = riders.has(m.part) ? 'unload' : m.to === mir.id || riders.has(m.to) ? 'load' : null
    world = itemsAfter(world, [m])
    let at = nodes.findIndex((n) => n.stop && n.id === m.at)
    if (at < 0 && uses) at = nodes.findIndex((n, i) => i >= from && n.stop?.kind === uses)
    from = Math.max(from, at)
    return { uses, at }
  })
}

export interface TopCheck {
  ok: boolean
  /** Kilograms on top, and the most that is allowed. */
  load: number
  payload: number
  text: string
  /** The part that hangs over the edge. */
  part?: string
}
/** Checks what stands on the mobile robot: the official payload, and that nothing hangs over the edge. */
export function checkTop(items: readonly Item[], mir: Item): TopCheck {
  const riders = [...ridersOf(mir.id, items)].map((id) => items.find((i) => i.id === id)!)
  const payload = mirSpecs.payload.value
  const load = riders.reduce((sum, r) => sum + (r.kind === 'box' ? weightOf(r) : 0), 0)
  const { half } = surfaces(mir)[0]
  const over = riders.find((r) => {
    const [x, y] = toItem(mir, r.x, r.y)
    const own = halfExtent(r.turn - mir.turn, r.size[0], r.size[1])
    return Math.abs(x) + own[0] > half[0] + 0.001 || Math.abs(y) + own[1] > half[1] + 0.001
  })
  const size = `${Math.round(mir.size[0] * 1000)} × ${Math.round(mir.size[1] * 1000)} mm`
  if (load > payload + 1e-6) return { ok: false, load, payload, text: `Too heavy: ${kg(load, payload)} of ${kg(payload)} on the MiR250.` }
  if (over) return { ok: false, load, payload, part: over.id, text: `${itemName(over)} hangs over the edge of the MiR250. Its top is ${size}.` }
  return { ok: true, load, payload, text: riders.length ? `${kg(load)} of ${kg(payload)} on top` : 'Nothing on top' }
}

export interface Pose2 {
  x: number
  y: number
  /** Degrees, and not wrapped, so that a turn can be followed. */
  turn: number
}
/** Puts the mobile robot somewhere else. Everything on top of it comes along. */
export function carry(items: readonly Item[], id: string, to: Pose2): Item[] {
  const from = items.find((i) => i.id === id)!
  if (from.x === to.x && from.y === to.y && from.turn === to.turn) return items as Item[]
  const riders = ridersOf(id, items)
  const next = { x: to.x, y: to.y, turn: wrapTurn(to.turn) }
  return items.map((o) => {
    if (o.id === id) return { ...o, ...next }
    if (!riders.has(o.id)) return o
    const [x, y] = toCell(next, ...toItem(from, o.x, o.y))
    return { ...o, x, y, turn: wrapTurn(o.turn + next.turn - from.turn) }
  })
}
