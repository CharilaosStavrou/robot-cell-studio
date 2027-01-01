/**
 * What would make an impossible task possible. Every suggestion has been planned to the end
 * before it is offered, so one click on it really solves the problem.
 */
import { catalog } from '../robots/catalog.ts'
import { models, robotIds } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { overlaps } from './check.ts'
import { assess, freeSpotOn, placedPart, rank, reachPart } from './fit.ts'
import { itemsAfter, validMoves } from './job.ts'
import type { Move } from './job.ts'
import { itemName, toCell, toItem } from './items.ts'
import type { Item } from './items.ts'
import { checkPart } from './load.ts'
import { FLOOR, moveItem, supportOf } from './place.ts'
import { planTask } from './shift.ts'
import { freeWay } from './drive.ts'
import { START, carry, linkMoves, mirOf, nextPointId, nodesOf, pointName, stopWords, withStop } from './route.ts'
import type { Point, Route } from './route.ts'
import { armSolids, solid } from '../collision/arm.ts'
import { STAND_HEIGHT } from './check.ts'
import { halfExtent, surfaces } from './items.ts'
import type { Failure, PlanInput, PlanResult } from './planner.ts'

export type Fix = { text: string; button: string } & (
  /** `items` is there when something has to move as well. */
  | { kind: 'robot'; robot: RobotId; items?: Item[] }
  | { kind: 'items'; items: Item[]; moves?: Move[] }
  | { kind: 'moves'; moves: Move[] }
  | { kind: 'route'; route: Route }
  | { kind: 'ready' }
  | { kind: 'gripper' }
  /** The other gripper. Null is the 2F-85. */
  | { kind: 'hand'; hand: Hand | null }
)

/** What plans a task here. With a humanoid in it, that is another one. */
let planned: (input: PlanInput) => PlanResult = planTask
const works = (input: PlanInput) => planned(input).ok
/** What stands where when a move begins, the mobile robot at its station included. */
const worldAt = ({ items, moves }: PlanInput, failure: Failure) => failure.world ?? itemsAfter(items, moves, failure.move)
const cm = (m: number) => `${Math.round(m * 1000)} mm`

/** Another arm on the same stand, the best ones first. */
function otherArm(input: PlanInput, failure: Failure): Fix | null {
  const { items, moves, place } = input
  const move = validMoves(moves, items)[failure.move]
  const world = worldAt(input, failure)
  const [part, to] = [move.part, move.to].map((id) => world.find((i) => i.id === id)!)
  const goal = placedPart(part, to, move.x, move.y, move.turn)
  const fits = rank(robotIds.filter((id) => id !== input.robot).map((id) => assess(id, part, goal, place, world, input.hand)))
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
export function shifted(input: PlanInput, id: string, way: [number, number], steps: number[], quick: (items: Item[]) => boolean): Fix | null {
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
  const world = worldAt(input, failure)
  const part = world.find((i) => i.id === move.part)!
  const base = failure.end === 'spot' ? world.find((i) => i.id === move.to)! : (supportOf(part, world) ?? part)
  const toward: [number, number] = [place.x - base.x, place.y - base.y]
  if (base.kind === 'mir' && input.route?.points.length) return stationCloser(input, failure, world, base)
  const reaches = (next: Item[]) => {
    const now = itemsAfter(next, moves, failure.move)
    const [p, to] = [move.part, move.to].map((id) => now.find((i) => i.id === id)!)
    const others = now.filter((i) => i.id !== p.id)
    const at = failure.end === 'spot' ? placedPart(p, to, move.x, move.y, move.turn) : p
    return reachPart(robot, at, place, others, input.hand).ok
  }
  return (
    shifted(input, base.id, toward, range(0.05, 1.5, 0.05), reaches) ??
    shifted(input, base.id, [-toward[0], -toward[1]], range(0.05, 0.3, 0.05), reaches)
  )
}

/** Moves the station instead, when the mobile robot stands too far from the arm or too close to it. */
function stationCloser(input: PlanInput, failure: Failure, world: Item[], mir: Item): Fix | null {
  const { robot, items, moves, place, route } = input
  const valid = validMoves(moves, items)
  const move = valid[failure.move]
  const links = linkMoves(items, valid, route!)
  const { at } = links[failure.move]
  if (at < 1) return null
  /** Everything else that the arm has to put on it there. */
  const also = valid.filter((m, i) => i !== failure.move && links[i].at === at && m.to === mir.id)
  const way = [place.x - mir.x, place.y - mir.y]
  const length = Math.hypot(...way) || 1
  let plans = 0
  for (const d of [...range(0.05, 1.5, 0.05), ...range(0.05, 0.3, 0.05).map((v) => -v)]) {
    const to = { x: Math.round((mir.x + (way[0] / length) * d) * 1000) / 1000, y: Math.round((mir.y + (way[1] / length) * d) * 1000) / 1000 }
    const now = carry(world, mir.id, { ...to, turn: mir.turn })
    const [p, on] = [move.part, move.to].map((id) => now.find((i) => i.id === id)!)
    const goal = failure.end === 'spot' ? placedPart(p, on, move.x, move.y, move.turn) : p
    if (!reachPart(robot, goal, place, now.filter((i) => i.id !== p.id), input.hand).ok) continue
    const spots = also.map((m) => placedPart(now.find((i) => i.id === m.part)!, on.kind === 'mir' ? on : now.find((i) => i.id === mir.id)!, m.x, m.y, m.turn))
    if (spots.some((o) => !reachPart(robot, o, place, now.filter((i) => i.id !== o.id), input.hand).ok)) continue
    const next = { ...route!, points: route!.points.map((o, i) => (i === at - 1 ? { ...o, ...to } : o)) }
    if (works({ ...input, route: next })) {
      return { kind: 'route', route: next, button: 'Move the station', text: `Moving ${pointName(at)} by ${cm(Math.abs(d))} ${d > 0 ? 'closer to the arm' : 'away from the arm'} makes the task work.` }
    }
    if (++plans >= 3) break
  }
  return null
}

/** Another way for the mobile robot around what blocks its path. The whole plan is checked with it. */
function wayRound(input: PlanInput, failure: Failure): Fix | null {
  const { place, robot, joints, gripper } = input
  // When the arm itself is in the way, its start pose counts as an obstacle.
  const { links, gripper: hand } = armSolids(models[robot], joints, gripper ? 0 : null, input.hand)
  const arm = failure.bump ? [] : [...links.flat(), ...hand].map((s) => solid(s.points.map((p) => [...toCell(place, p[0], p[1]), p[2] + STAND_HEIGHT])))
  let route = input.route!
  let now = failure
  let extra = 0
  for (let round = 0; round < 6; round++) {
    const world = now.world ?? input.items
    const mir = mirOf(world)!
    const nodes = nodesOf(mirOf(input.items)!, route)
    const after = now.after!
    // Points in between that are no stations may go: the next stop is what counts.
    const stop = nodes.findIndex((n, i) => i > after && (n.stop || i === nodes.length - 1))
    if (stop < 0) return null
    let better: { route: Route; now: Failure } | null = null
    for (const to of new Set([after + 1, stop])) {
      const [a, b, before] = [nodes[after], nodes[to], nodes[to - 1]]
      const same = (Math.atan2(b.y - before.y, b.x - before.x) * 180) / Math.PI
      for (const arrive of b.stop ? [same, null] : [null]) {
        const way = freeWay(a, b, arrive, mir, world, place, arm)
        if (!way?.length) continue
        const points: Point[] = nodes.slice(1, after + 1)
        for (const p of way) points.push({ id: nextPointId([...points, ...route.points]), ...p })
        const next: Route = { ...route, points: [...points, ...nodes.slice(to)] }
        const result = planned({ ...input, route: next })
        if (result.ok) {
          extra += way.length
          const around = failure.blocker ? itemName(input.items.find((i) => i.id === failure.blocker)!) : failure.bump ? 'the robot stand' : 'the arm'
          return { kind: 'route', route: next, button: 'Use the free route', text: `There is a free way around ${around}, with ${extra} new ${extra === 1 ? 'point' : 'points'}. It is shown as a dashed line.` }
        }
        // Free up to here, but blocked farther on: go on from there.
        if (result.cause === 'drive' && result.after! >= points.length && !better) better = { route: next, now: result }
      }
    }
    if (!better) return null
    extra += better.route.points.length - route.points.length
    ;({ route, now } = better)
  }
  return null
}

/** Moves a point where the robot cannot stand or turn to the nearest place where it can. */
function betterPoint(input: PlanInput, failure: Failure): Fix | null {
  const { points } = input.route!
  for (const index of new Set([failure.after!, failure.after! + 1])) {
    const at = points[index - 1]
    if (!at) continue
    let plans = 0
    for (const d of [0.1, 0.2, 0.3, 0.45, 0.6, 0.8]) {
      for (let k = 0; k < 8; k++) {
        const to = { x: Math.round((at.x + Math.cos((k * Math.PI) / 4) * d) * 1000) / 1000, y: Math.round((at.y + Math.sin((k * Math.PI) / 4) * d) * 1000) / 1000 }
        const route = { ...input.route!, points: points.map((p, i) => (i === index - 1 ? { ...p, ...to } : p)) }
        if (works({ ...input, moves: [], route }) && plans++ < 4 && works({ ...input, route })) {
          return { kind: 'route', route, button: `Move ${pointName(index)}`, text: `Moving ${pointName(index)} by ${cm(d)} gives the MiR250 enough room.` }
        }
      }
    }
  }
  return null
}

/** Ways out for everything that has to do with the mobile robot. */
function forMobile(input: PlanInput, failure: Failure): (Fix | null)[] {
  const { items, moves, place } = input
  const route = input.route!
  const valid = validMoves(moves, items)
  const { cause, blocker } = failure
  if (cause === 'drive') {
    const round = wayRound(input, failure)
    return [round, round || !failure.bump ? null : betterPoint(input, failure), blocker ? aside(input, blocker) : null]
  }
  const move = valid[failure.move]
  if (cause === 'station') {
    const kind = move.to === mirOf(items)!.id ? 'load' : 'unload'
    const near = nodesOf(mirOf(items)!, route)
      .map((n, i) => ({ ...n, i }))
      .filter((n) => !n.stop)
      .sort((a, b) => Math.hypot(a.x - place.x, a.y - place.y) - Math.hypot(b.x - place.x, b.y - place.y))
    for (const { id, i } of near.slice(0, 3)) {
      const next = withStop(route, id, { kind, seconds: 5, marker: true })
      if (!works({ ...input, route: next })) continue
      const where = id === START ? 'where it starts' : `at ${pointName(i)}`
      return [{ kind: 'route', route: next, button: `Add the station`, text: `"${stopWords[kind].label}" ${where} works: the arm can reach the MiR250 there.` }]
    }
  }
  if (cause === 'order') {
    const links = linkMoves(items, valid, route)
    let at = 0
    const sorted = valid.map((m, i) => ({ m, at: (at = links[i].at < 0 ? at : links[i].at) })).sort((a, b) => a.at - b.at).map(({ m }) => m)
    if (works({ ...input, moves: sorted })) return [{ kind: 'moves', moves: sorted, button: 'Change the order', text: 'Do the parts in the order in which the MiR250 reaches the stations.' }]
  }
  if (cause === 'top' && move) {
    const [part, to] = [move.part, move.to].map((id) => items.find((i) => i.id === id)!)
    const own = halfExtent(move.turn, part.size[0], part.size[1])
    const { half } = surfaces(to)[0]
    const inside = (v: number, k: 0 | 1) => Math.min(Math.max(0, half[k] - own[k]), Math.max(-Math.max(0, half[k] - own[k]), v))
    const [x, y] = [inside(move.x, 0), inside(move.y, 1)]
    if (x !== move.x || y !== move.y) {
      const next = valid.map((m) => (m === move ? { ...m, x, y } : m))
      if (works({ ...input, moves: next })) return [{ kind: 'moves', moves: next, button: 'Move it inwards', text: `${itemName(part)} fits when it stands farther from the edge.` }]
    }
    let next = valid
    const out: string[] = []
    for (let f: Failure = failure; f.cause === 'top' && next[f.move]; ) {
      out.push(itemName(items.find((i) => i.id === next[f.move].part)!))
      const { part: id } = next[f.move]
      next = next.filter((m) => m.part !== id)
      const r = planned({ ...input, moves: next })
      if (r.ok) return next.length ? [{ kind: 'moves', moves: next, button: 'Leave it out', text: `The task works without ${out.join(' and ')}.` }] : []
      f = r
    }
  }
  return []
}

/** For a task that needs both: another arm, and a table that comes closer to it. */
function armAndCloser(input: PlanInput, failure: Failure): Fix | null {
  const part = input.items.find((i) => i.id === validMoves(input.moves, input.items)[failure.move].part)!
  for (const robot of robotIds.filter((id) => id !== input.robot && checkPart(part, id, true, input.hand).ok).slice(0, 3)) {
    const next = { ...input, robot, gripper: true, closed: false, joints: models[robot].ready.slice() }
    const result = planned(next)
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

/** The other gripper, when only the one on the arm cannot hold the part. */
function otherHand(input: PlanInput, failure: Failure): Fix | null {
  const part = input.items.find((i) => i.id === validMoves(input.moves, input.items)[failure.move].part)!
  const { hand, ...rest } = input
  const next: PlanInput = { ...rest, ...(!hand && { hand: 'vacuum' }), closed: false }
  if (checkPart(part, input.robot, true, hand).ok || !checkPart(part, input.robot, true, next.hand).ok || !works(next)) return null
  return hand
    ? { kind: 'hand', hand: null, button: 'Use the 2F-85', text: 'With the fingers of the 2F-85 the arm can do this whole task.' }
    : { kind: 'hand', hand: 'vacuum', button: 'Use the vacuum gripper', text: 'With the generic vacuum gripper the arm can do this whole task. Whether suction holds the real part is not calculated.' }
}

/** Suggestions for a task that cannot be planned. Each one solves all of it. */
export function findFixes(input: PlanInput, failure: Failure, by: typeof planned = planTask): Fix[] {
  planned = by
  const { items, moves } = input
  const { cause, blocker } = failure
  if (cause === 'empty') return []
  if (cause === 'drive' || cause === 'station' || cause === 'order' || cause === 'top') return forMobile(input, failure).filter((f) => f !== null)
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
    const world = worldAt(input, failure)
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
  if (cause === 'load') found.push(otherHand(input, failure))
  if (cause === 'reach' || cause === 'way' || cause === 'load') found.push(otherArm(input, failure))
  if ((cause === 'reach' || cause === 'load') && !found.some(Boolean)) found.push(armAndCloser(input, failure))
  return found.filter((f) => f !== null)
}
