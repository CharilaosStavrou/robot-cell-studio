/** A task for the arm: which parts go where, in which order. The planner turns it into movements. */
import { itemsOverlap } from './check.ts'
import type { Place } from './check.ts'
import { freeSpotOn, gripSides, onSurface, placedPart } from './fit.ts'
import type { Task } from './fit.ts'
import { halfExtent, humanoidOf, surfaces, toItem } from './items.ts'
import type { Item } from './items.ts'
import type { Hand } from '../robots/models.ts'

/** One part and where it goes: a point on another item, and the turn of the part on it in degrees. */
export interface Move extends Task {
  to: string
  turn: number
  /** The point of the path where the mobile robot stands meanwhile, when the user chose one. */
  at?: string
  /** Who does it. Without it, the arm. */
  by?: 'humanoid'
}
export interface Job {
  moves: Move[]
}
export const MAX_MOVES = 60

export type StepKind = 'approach' | 'grip' | 'lift' | 'move' | 'place' | 'release' | 'retreat' | 'return' | 'wait'
export const stepWords: Record<StepKind, { label: string; text: string }> = {
  approach: { label: 'Approach', text: 'With open fingers, the arm goes above the part and then straight down to it.' },
  grip: { label: 'Grip', text: 'The fingers close until they touch both sides of the part.' },
  lift: { label: 'Lift', text: 'The part goes straight up, clear of what it stood on.' },
  move: { label: 'Move', text: 'The arm carries the part to a point above its destination.' },
  place: { label: 'Place', text: 'The part goes straight down, more slowly, until it stands.' },
  release: { label: 'Release', text: 'The fingers open and let go of the part.' },
  retreat: { label: 'Retreat', text: 'The empty gripper goes straight up, clear of the part.' },
  return: { label: 'Return', text: 'The arm goes back to where it started, ready for the next round.' },
  wait: { label: 'Wait', text: 'The arm stands still until the mobile robot is where it should be.' },
}

/** What differs with the vacuum gripper. */
const suctionWords: Partial<typeof stepWords> = {
  approach: { label: 'Approach', text: 'The arm goes above the part and then straight down, until the cups lie on its top.' },
  grip: { label: 'Suction on', text: 'The cups take hold of the top. Whether suction holds the real part is not calculated.' },
  release: { label: 'Suction off', text: 'The cups let go of the part.' },
}
export const wordsOf = (kind: StepKind, hand?: Hand) => (hand && suctionWords[kind]) || stepWords[kind]

/** The items after the first `count` moves. Moves whose part or destination is gone change nothing. */
export function itemsAfter(items: readonly Item[], moves: readonly Move[], count = moves.length): Item[] {
  let world = items as Item[]
  for (const m of moves.slice(0, count)) {
    const [part, to] = [m.part, m.to].map((id) => world.find((i) => i.id === id))
    if (part && to) world = world.map((i) => (i === part ? placedPart(part, to, m.x, m.y, m.turn) : i))
  }
  return world
}

/** Leaves out moves whose part or destination does not exist, or could not work at all. */
export const validMoves = (moves: readonly Move[], items: readonly Item[]): Move[] =>
  moves.filter((m) => {
    const [part, to] = [m.part, m.to].map((id) => items.find((i) => i.id === id))
    return part?.kind === 'box' && to !== undefined && to !== part && surfaces(to).length > 0 && (!m.by || humanoidOf(items) !== undefined)
  })

/** Room between parts in a grid. The open fingers need more than the sides they do not touch. */
const SIDE_GAP = 0.02
const OPEN_HALF = 0.08

/** Room for the hand of a humanoid on each of the two sides that it holds, so that it can let go. */
const PALM_GAP = 0.2

/** Free space the hand needs beside a part, along its width and its depth. */
function handRoom(part: Pick<Item, 'size'>, by?: Move['by']): [number, number] {
  if (by) return [PALM_GAP, 0.03]
  const across = gripSides(part)[0]
  const gap: [number, number] = [SIDE_GAP, SIDE_GAP]
  gap[across] = Math.max(SIDE_GAP, OPEN_HALF - part.size[across] / 2)
  return gap
}

/** Where a part goes when the user points at a spot: there, or at the nearest spot with room for the hand. */
export function spotNear(part: Item, to: Item, x: number, y: number, world: readonly Item[], by?: Move['by']): [number, number] {
  const want = onSurface(part, to, x, y)
  const gap = handRoom(part, by)
  const wide: Item = { ...part, size: [part.size[0] + 2 * gap[0], part.size[1] + 2 * gap[1], part.size[2]] }
  const others = world.filter((i) => i.id !== part.id && i.id !== to.id)
  const free = (p: Item, at: [number, number]) => !others.some((o) => itemsOverlap(placedPart(p, to, ...at), o))
  if (free(wide, want)) return want
  const roomy = freeSpotOn(wide, to, world, want)
  return free(wide, roomy) ? onSurface(part, to, ...roomy) : freeSpotOn(part, to, world, want)
}

/**
 * A humanoid reaches over the edge of a table or a pallet, but not far. A place in the middle is
 * pulled to the nearest edge, or to the one on the side of the humanoid when it is about the same.
 */
export function easySpot(part: Item, to: Item, [x, y]: readonly [number, number], from: [number, number]): [number, number] {
  const { at, half } = surfaces(to)[0]
  const own = [part.size[0] / 2, part.size[1] / 2]
  const [fx, fy] = toItem(to, ...from)
  const edges = ([0, 1] as const).flatMap((k) =>
    [1, -1].map((side) => {
      const v = k ? y : x
      const edge = at[k] + side * half[k]
      return { k, side, edge, far: side * (edge - v), near: side * ((k ? fy : fx) - at[k]) > 0 ? 0 : 0.1 }
    }),
  )
  const best = edges.reduce((a, b) => (b.far + b.near < a.far + a.near ? b : a))
  const margin = own[best.k] + 0.03
  if (edges.some((e) => e.far <= own[e.k] + REACH_IN)) return [x, y]
  const pulled = best.edge - best.side * margin
  return best.k ? [x, pulled] : [pulled, y]
}
/** Metres that the box may be away from the edge. */
const REACH_IN = 0.12

export interface Grid {
  columns: number
  rows: number
}
interface Layout extends Grid {
  /** Distance from one part to the next, along both sides of the destination. */
  pitch: [number, number]
}
/** The largest grid of parts like this one that fits on a surface. */
export function gridRoom(part: Pick<Item, 'size'>, to: Item, turn = 0, by?: Move['by']): Layout {
  const { half } = surfaces(to)[0]
  const gap = handRoom(part, by)
  const quarter = Math.abs(turn) % 180 === 90
  const own = halfExtent(turn, part.size[0], part.size[1])
  const spare = quarter ? [gap[1], gap[0]] : gap
  const pitch: [number, number] = [own[0] * 2 + spare[0], own[1] * 2 + spare[1]]
  const fit = (k: 0 | 1) => Math.max(1, Math.floor((half[k] * 2 + spare[k] + 1e-9) / pitch[k]))
  return { columns: fit(0), rows: fit(1), pitch }
}

/** Rows and columns for a number of parts: as square as the surface allows, longer along its longer side. */
export function gridShape(count: number, room: Layout): Grid {
  let best: Grid & { score: number } = { columns: room.columns, rows: room.rows, score: Infinity }
  for (let columns = 1; columns <= room.columns; columns++) {
    const rows = Math.ceil(count / columns)
    if (rows > room.rows) continue
    const score = Math.abs((columns * room.pitch[0]) / (room.columns * room.pitch[0]) - (rows * room.pitch[1]) / (room.rows * room.pitch[1])) + (columns * rows - count) * 0.2
    if (score < best.score) best = { columns, rows, score }
  }
  return { columns: best.columns, rows: best.rows }
}

/**
 * Puts parts in rows on a surface, the spots farthest from the robot first so that the arm
 * does not have to reach over what it has already put down. Spots that are taken are left out.
 */
export function gridMoves(
  parts: readonly Item[],
  to: Item,
  { columns, rows }: Grid,
  place: Place,
  items: readonly Item[],
  turn = 0,
  by?: Move['by'],
): Move[] {
  if (!parts.length) return []
  const { at } = surfaces(to)[0]
  const { pitch } = gridRoom(parts[0], to, turn, by)
  const robot = toItem(to, place.x, place.y)
  const moving = new Set(parts.map((p) => p.id))
  const others = items.filter((i) => i.id !== to.id && !moving.has(i.id))
  const spots: [number, number][] = []
  for (let c = 0; c < columns; c++) {
    for (let r = 0; r < rows; r++) spots.push([at[0] + (c - (columns - 1) / 2) * pitch[0], at[1] + (r - (rows - 1) / 2) * pitch[1]])
  }
  const far = ([x, y]: [number, number]) => Math.hypot(x - robot[0], y - robot[1])
  return spots
    .filter(([x, y]) => !others.some((o) => itemsOverlap(placedPart(parts[0], to, x, y, turn), o)))
    .sort((a, b) => far(b) - far(a))
    .slice(0, parts.length)
    .map(([x, y], i) => ({ part: parts[i].id, to: to.id, x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4, turn, ...(by && { by }) }))
}
