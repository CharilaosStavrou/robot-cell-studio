/**
 * What would make an impossible task possible. Every suggestion has been planned to the end
 * before it is offered, so one click on it really solves the problem.
 */
import { catalog } from '../robots/catalog.ts'
import { models, robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { overlaps } from './check.ts'
import { assess, freeSpotOn, placedPart, rank, reachPart } from './fit.ts'
import { itemsAfter, validMoves } from './job.ts'
import type { Move } from './job.ts'
import { itemName, toCell, toItem } from './items.ts'
import type { Item } from './items.ts'
import { checkPart } from './load.ts'
import { FLOOR, moveItem, supportOf } from './place.ts'
import { planJob } from './planner.ts'
import type { Failure, PlanInput } from './planner.ts'

export type Fix = { text: string; button: string } & (
  /** `items` is there when something has to move as well. */
  | { kind: 'robot'; robot: RobotId; items?: Item[] }
  | { kind: 'items'; items: Item[] }
  | { kind: 'moves'; moves: Move[] }
  | { kind: 'ready' }
  | { kind: 'gripper' }
)

const works = (input: PlanInput) => planJob(input).ok
const cm = (m: number) => `${Math.round(m * 1000)} mm`

/** Another arm on the same stand, the best ones first. */
function otherArm(input: PlanInput, failure: Failure): Fix | null {
  const { items, moves, place } = input
  const move = validMoves(moves, items)[failure.move]
  const world = itemsAfter(items, moves, failure.move)
  const [part, to] = [move.part, move.to].map((id) => world.find((i) => i.id === id)!)
  const goal = placedPart(part, to, move.x, move.y, move.turn)
  const fits = rank(robotIds.filter((id) => id !== input.robot).map((id) => assess(id, part, goal, place, world)))
  for (const { robot, verdict } of fits.filter((f) => f.verdict === 'fits' || f.verdict === 'tight').slice(0, 3)) {
    if (!works({ ...input, robot, gripper: true, closed: false, joints: models[robot].ready.slice() })) continue
    const name = catalog[robot].name
    return {
      kind: 'robot',
      robot,
      button: `Use the ${catalog[robot].short ?? name}`,
      text: `The ${name} can do this whole task from the same place${verdict === 'tight' ? ', close to its payload limit' : ''}.`,
    }
  }
  return null
}

/** Moves one item in small steps along a direction until the whole task works. */
function shifted(input: PlanInput, id: string, way: [number, number], steps: number[], quick: (items: Item[]) => boolean): Fix | null {
  const item = input.items.find((i) => i.id === id)
  const length = Math.hypot(...way)
  if (!item || length < 1e-6) return null
  const before = overlaps(input.items, input.place).length
  let plans = 0
  for (const d of steps) {
    const [x, y] = [item.x + (way[0] / length) * d, item.y + (way[1] / length) * d]
    if (Math.max(Math.abs(x), Math.abs(y)) > FLOOR) break
    const items = moveItem(input.items, id, { x, y })
    if (overlaps(items, input.place).length > before || !quick(items)) continue
    if (works({ ...input, items })) {
      return { kind: 'items', items, button: `Move ${itemName(item)}`, text: `Moving ${itemName(item)} by ${cm(d)} makes the task work.` }
    }
    if (++plans >= 3) break
  }
  return null
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Math.round((from + i * step) * 1000) / 1000)

/** Brings what is too far away closer to the robot, or moves it out when it is too close. */
function closer(input: PlanInput, failure: Failure): Fix | null {
  const { robot, items, moves, place } = input
  const move = validMoves(moves, items)[failure.move]
  const world = itemsAfter(items, moves, failure.move)
  const part = world.find((i) => i.id === move.part)!
  const base = failure.end === 'spot' ? world.find((i) => i.id === move.to)! : (supportOf(part, world) ?? part)
  const toward: [number, number] = [place.x - base.x, place.y - base.y]
  const reaches = (next: Item[]) => {
    const now = itemsAfter(next, moves, failure.move)
    const [p, to] = [move.part, move.to].map((id) => now.find((i) => i.id === id)!)
    const others = now.filter((i) => i.id !== p.id)
    const at = failure.end === 'spot' ? placedPart(p, to, move.x, move.y, move.turn) : p
    return reachPart(robot, at, place, others).ok
  }
  return (
    shifted(input, base.id, toward, range(0.05, 1.5, 0.05), reaches) ??
    shifted(input, base.id, [-toward[0], -toward[1]], range(0.05, 0.3, 0.05), reaches)
  )
}

/** For a task that needs both: another arm, and a table that comes closer to it. */
function armAndCloser(input: PlanInput, failure: Failure): Fix | null {
  const part = input.items.find((i) => i.id === validMoves(input.moves, input.items)[failure.move].part)!
  for (const robot of robotIds.filter((id) => id !== input.robot && checkPart(part, id).ok).slice(0, 3)) {
    const next = { ...input, robot, gripper: true, closed: false, joints: models[robot].ready.slice() }
    const result = planJob(next)
    if (result.ok || result.cause !== 'reach') continue
    const fix = closer(next, result)
    if (fix?.kind !== 'items') continue
    const { name, short } = catalog[robot]
    return {
      kind: 'robot',
      robot,
      items: fix.items,
      button: `Use the ${short ?? name} and move it`,
      text: `The ${name} can carry it. ${fix.text.replace(' makes the task work', ' then brings everything within its reach')}`,
    }
  }
  return null
}

/** Moves what is in the way: outward from the robot, or to one side. */
function aside(input: PlanInput, id: string): Fix | null {
  const item = input.items.find((i) => i.id === id)
  if (!item) return null
  const out: [number, number] = [item.x - input.place.x, item.y - input.place.y]
  const [ax, ay] = toItem({ x: 0, y: 0, turn: 0 }, -out[1], out[0])
  for (const way of [out, [ax, ay], [-ax, -ay], [-out[0], -out[1]]] as [number, number][]) {
    const fix = shifted(input, id, way, way === out ? [0.15, 0.4, 0.8] : [0.2, 0.6], () => true)
    if (fix) return fix
  }
  return null
}

/** Suggestions for a task that cannot be planned. Each one solves all of it. */
export function findFixes(input: PlanInput, failure: Failure): Fix[] {
  const { items, moves } = input
  const { cause, blocker } = failure
  if (cause === 'empty') return []
  if (cause === 'no-gripper') return [{ kind: 'gripper', button: 'Add the gripper', text: 'The Robotiq 2F-85 can hold parts up to 85 mm wide.' }]
  if (cause === 'start') {
    return works({ ...input, joints: models[input.robot].ready.slice(), closed: false })
      ? [{ kind: 'ready', button: 'Use the start pose', text: 'From its normal start pose the arm can do this task.' }]
      : []
  }
  const valid = validMoves(moves, items)
  const move = valid[failure.move]
  const found: (Fix | null)[] = []
  if (cause === 'taken') {
    const world = itemsAfter(items, valid, failure.move)
    const [part, to] = [move.part, move.to].map((id) => world.find((i) => i.id === id)!)
    const [x, y] = freeSpotOn(part, to, world)
    const next = valid.map((m, i) => (i === failure.move ? { ...m, x, y, turn: 0 } : m))
    if (works({ ...input, moves: next })) {
      found.push({ kind: 'moves', moves: next, button: 'Use a free spot', text: `There is room for ${itemName(part)} ${cm(Math.hypot(...toCell({ x: 0, y: 0, turn: 0 }, x - move.x, y - move.y)))} away on ${itemName(to)}.` })
    }
  }
  if (cause === 'covered') {
    const at = valid.findIndex((m, i) => i > failure.move && m.part === blocker)
    const next = at < 0 ? [] : [...valid.slice(0, failure.move), valid[at], ...valid.slice(failure.move, at), ...valid.slice(at + 1)]
    if (next.length && works({ ...input, moves: next })) {
      found.push({ kind: 'moves', moves: next, button: 'Change the order', text: `Take ${itemName(items.find((i) => i.id === blocker)!)} first.` })
    }
  }
  if (cause === 'reach') found.push(closer(input, failure))
  if (cause === 'way' && blocker) found.push(aside(input, blocker))
  if (cause === 'reach' || cause === 'way' || cause === 'load') found.push(otherArm(input, failure))
  if ((cause === 'reach' || cause === 'load') && !found.some(Boolean)) found.push(armAndCloser(input, failure))
  return found.filter((f) => f !== null)
}
