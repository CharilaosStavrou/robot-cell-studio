/**
 * What would make a task work that a humanoid cannot do. As for the arm, every suggestion has
 * been planned to the end before it is offered.
 */
import { overlaps } from '../cell/check.ts'
import { placedPart } from '../cell/fit.ts'
import { findFixes, shifted } from '../cell/fixes.ts'
import type { Fix } from '../cell/fixes.ts'
import { swapped } from '../cell/humanoid.ts'
import { spotNear, validMoves } from '../cell/job.ts'
import type { Move } from '../cell/job.ts'
import { humanoidOf, itemName, kinds, newItem, toItem, weightOf } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { checkPart } from '../cell/load.ts'
import { moveItem, resizeItem, supportOf } from '../cell/place.ts'
import type { Failure, PlanInput } from '../cell/planner.ts'
import { toRad } from '../kinematics/math.ts'
import { HANDS, WALK_SPEED, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { planAll } from './crew.ts'
import { planCarry } from './task.ts'

const cm = (m: number) => `${Math.round(m * 1000)} mm`
/** Milliseconds after which no new idea is tried. */
const PATIENCE = 20_000
let until = 0
const works = (input: PlanInput) => performance.now() < until && planAll(input).ok

/** Does the move that failed work now, from where the humanoid begins? A quick look before all of the task is planned. */
function alone({ items, moves, place }: PlanInput, index: number): boolean {
  const me = humanoidOf(items)
  const move = moves[index]
  const [part, to] = [move.part, move.to].map((id) => items.find((i) => i.id === id)!)
  if (!me || performance.now() > until) return false
  return planCarry({
    robot: me.kind, speed: me.pace ?? WALK_SPEED.usual, start: { x: me.x, y: me.y, a: toRad(me.turn) }, items: items.filter((i) => i.id !== me.id), stand: place,
    box: part.id, goal: placedPart(part, to, move.x, move.y, move.turn), onto: to.id,
  }).ok
}

export function crewFixes(input: PlanInput, failure: Failure): Fix[] {
  until = performance.now() + PATIENCE
  const moves = validMoves(input.moves, input.items)
  const move = moves[failure.move]
  const { cause, end, blocker } = failure
  // What concerns the arm, or only the order and free places, is the same as without a humanoid.
  if (!move?.by || cause === 'covered') return findFixes(input, failure, planAll)
  const { items } = input
  const me = humanoidOf(items)!
  const { name } = humanoidCatalog[me.kind]
  const [part, to] = [move.part, move.to].map((id) => items.find((i) => i.id === id)!)
  const base = end === 'spot' ? to : supportOf(part, items)
  const found: (Fix | null)[] = []
  const change = (patch: Partial<Move>) => moves.map((m, i) => (i === failure.move ? { ...m, ...patch } : m))

  /** The same with the other humanoid. */
  const other = (): Fix | null => {
    const kind = me.kind === 'apollo' ? 'g1' : 'apollo'
    const { across, tall } = HANDS[kind]
    const own = moves.filter((m) => m.by).map((m) => items.find((i) => i.id === m.part)!)
    if (own.some((p) => weightOf(p) > humanoidSpecs[kind].payload.value || p.size[2] < tall[0] || p.size[2] > tall[1] || Math.min(p.size[0], p.size[1]) > across[1])) return null
    const next = swapped(items, kind)
    if (!works({ ...input, items: next })) return null
    return { kind: 'items', items: next, button: `Use ${kinds[kind].short ?? kinds[kind].label}`, text: `${humanoidCatalog[kind].name} can do this whole task.` }
  }
  /** Give this part to the arm. */
  const byArm = (): Fix | null => {
    if (!checkPart(part, input.robot).ok || !input.gripper) return null
    const next = moves.map((m, i) => {
      if (i !== failure.move) return m
      const { by: _, ...rest } = m
      return rest
    })
    return works({ ...input, moves: next }) ? { kind: 'moves', moves: next, button: 'Let the arm do it', text: `The arm can take ${itemName(part)} there.` } : null
  }
  /** Brings the box, or the place where it goes, closer to an edge in steps. */
  const closer = (): Fix | null => {
    if (!base) return null
    const at = end === 'spot' ? toItem(to, ...placeOf(move, to)) : toItem(base, part.x, part.y)
    const turned = (end === 'spot' ? move.turn : part.turn - base.turn) % 180 !== 0
    const own = turned ? [part.size[1] / 2, part.size[0] / 2] : [part.size[0] / 2, part.size[1] / 2]
    const room = [base.size[0] / 2 - own[0], base.size[1] / 2 - own[1]]
    const ways = ([0, 1] as const).flatMap((k) => [1, -1].map((s) => ({ k, s, by: room[k] - s * at[k] })))
      .filter((w) => w.by > 0.02)
      .sort((a, b) => a.by - b.by)
    let plans = 0
    for (const share of [0.5, 0.97]) {
      for (const { k, s, by } of ways) {
        if (plans++ > 5) return null
        const next = [...at] as [number, number]
        next[k] += s * by * share
        const [x, y] = next.map((v) => Math.round(v * 1000) / 1000)
        const text = `${cm(by * share)} closer to the edge of ${itemName(base)}`
        if (end === 'spot') {
          const list = change({ x, y })
          if (alone({ ...input, moves: list }, failure.move) && works({ ...input, moves: list })) return { kind: 'moves', moves: list, button: 'Move the spot', text: `It works with the spot ${text}.` }
        } else {
          const [cx, cy] = placeOf({ x, y }, base)
          const list = moveItem(items, part.id, { x: cx, y: cy })
          if (overlaps(list, input.place).length <= overlaps(items, input.place).length && alone({ ...input, items: list }, failure.move) && works({ ...input, items: list })) {
            return { kind: 'items', items: list, button: `Move ${itemName(part)}`, text: `It works with ${itemName(part)} ${text}.` }
          }
        }
      }
    }
    return null
  }
  /** Makes a table lower or higher, or puts a pallet under a box on the floor. */
  const level = (): Fix | null => {
    if (!base) {
      const pallet = newItem('pallet', items, part.x, part.y)
      const quarter = part.turn % 180 !== 0
      const own = quarter ? [part.size[1], part.size[0]] : part.size
      // Near an edge of the pallet the box is easy to take. Which side is free depends on the cell.
      const off = [pallet.size[0] / 2 - own[0] / 2 - 0.03, pallet.size[1] / 2 - own[1] / 2 - 0.03]
      for (const [dx, dy] of [[0, off[1]], [0, -off[1]], [off[0], 0], [-off[0], 0]]) {
        const next = [...items.map((i) => (i.id === part.id ? { ...i, z: pallet.size[2] } : i)), { ...pallet, x: Math.round((part.x + dx) * 1000) / 1000, y: Math.round((part.y + dy) * 1000) / 1000 }]
        if (overlaps(next, input.place).length > overlaps(items, input.place).length) continue
        if (alone({ ...input, items: next }, failure.move) && works({ ...input, items: next })) return { kind: 'items', items: next, button: 'Add a pallet', text: `It works with ${itemName(part)} on a pallet.` }
      }
      return null
    }
    const { range } = kinds[base.kind]
    const wanted = Number(/about (\d+) mm works/.exec(failure.why)?.[1]) / 1000
    if (!range || !Number.isFinite(wanted)) return null
    const down = wanted < base.size[2]
    let plans = 0
    for (const h of [wanted, wanted + (down ? -0.1 : 0.1), wanted + (down ? -0.2 : 0.2)]) {
      if (h < range[0][2] || h > range[1][2] || plans++ > 3) continue
      const next = resizeItem(items, base.id, [base.size[0], base.size[1], h])
      if (alone({ ...input, items: next }, failure.move) && works({ ...input, items: next })) {
        return { kind: 'items', items: next, button: `Make it ${cm(h)} high`, text: `${itemName(base)} at a height of ${cm(h)} works.` }
      }
    }
    return null
  }
  /** Moves what is in the way, or the table itself, until there is room. */
  const room = (): Fix | null => {
    const steps = [0.2, 0.4, 0.7, 1.1]
    for (const id of [blocker, base?.id]) {
      const item = items.find((i) => i.id === id)
      if (!item || item.kind === 'mir') continue
      const mid = end === 'spot' ? to : part
      const out: [number, number] = [item.x - mid.x, item.y - mid.y]
      const ways: [number, number][] = item.id === base?.id ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [out, [-out[1], out[0]], [out[1], -out[0]]]
      for (const way of ways) {
        const fix = shifted(input, item.id, way, steps, (next) => alone({ ...input, items: next }, failure.move))
        if (fix) return fix
      }
    }
    return null
  }

  findFixes(input, { ...failure, cause: 'empty' }, planAll) // so that shifted() plans with the humanoid too
  if (cause === 'heavy' || cause === 'size') found.push(other(), byArm())
  if (cause === 'height') found.push(level(), other())
  if (cause === 'edge' || cause === 'tight') found.push(closer())
  if ((cause === 'room' || cause === 'way' || cause === 'tight') && !found.some(Boolean)) found.push(room())
  if (cause === 'edge' && !found.some(Boolean)) found.push(byArm())
  if (cause === 'tight' && !found.some(Boolean)) found.push(other())
  if (cause === 'taken') {
    const [x, y] = spotNear(part, to, move.x, move.y, items, 'humanoid')
    const next = change({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 })
    if (works({ ...input, moves: next })) found.push({ kind: 'moves', moves: next, button: 'Use a free spot', text: `There is room for ${itemName(part)} on another place of ${itemName(to)}.` })
  }
  if (cause === 'between' || cause === 'order') {
    const own = moves.filter((m) => m.by)
    for (const next of [[...own, ...moves.filter((m) => !m.by)], [...moves.filter((m) => !m.by), ...own]]) {
      if (next.every((m, i) => m === moves[i]) || !works({ ...input, moves: next })) continue
      found.push({ kind: 'moves', moves: next, button: 'Change the order', text: next[0].by ? `It works when ${name} does its parts first.` : `It works when the arm does its parts first.` })
      break
    }
  }
  return found.filter((f) => f !== null)
}
function placeOf({ x, y }: Pick<Move, 'x' | 'y'>, on: Item): [number, number] {
  const { x: cx, y: cy } = placedPart({ ...on, size: [0.01, 0.01, 0.01] }, on, x, y)
  return [cx, cy]
}
