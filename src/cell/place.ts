/** Where things end up: resting on each other, snapping and finding a free spot. */
import { surfaces, halfExtent, kinds, toCell, toItem, wrapTurn } from './items.ts'
import type { Item } from './items.ts'

export const GRID = 0.05
export const TURN_STEP = 15
/** Half the size of the floor one can build on. */
export const FLOOR = 15
const SAME = 0.002

const mm = (v: number) => Math.round(v * 1000) / 1000
export const onFloor = (v: number) => mm(Math.min(FLOOR, Math.max(-FLOOR, v)))

/** Height of the surface of `below` at a point, or null when the point is beside it. */
function surfaceAt(below: Item, x: number, y: number): number | null {
  const [lx, ly] = toItem(below, x, y)
  for (const s of surfaces(below)) {
    if (Math.abs(lx - s.at[0]) <= s.half[0] && Math.abs(ly - s.at[1]) <= s.half[1]) return below.z + s.z
  }
  return null
}

/** Heights an item could stand at over a point, highest first. The floor is always one. */
export function heightsAt(x: number, y: number, others: readonly Item[]): number[] {
  const all = others.flatMap((o) => surfaceAt(o, x, y) ?? [])
  return [...all.sort((a, b) => b - a), 0]
}

export const restHeight = (item: Item, others: readonly Item[]) =>
  kinds[item.kind].stacks ? mm(heightsAt(item.x, item.y, others)[0]) : 0

/** What an item stands on, or null for the floor. */
export const supportOf = (item: Item, items: readonly Item[]) =>
  items.find((o) => o.id !== item.id && item.z > 0 && Math.abs((surfaceAt(o, item.x, item.y) ?? -9) - item.z) < SAME) ??
  null

/** Everything that stands on an item, directly or on top of something that does. */
export function ridersOf(id: string, items: readonly Item[]): Set<string> {
  const riders = new Set<string>()
  const grow = (below: string) => {
    for (const item of items) {
      if (item.id === id || riders.has(item.id) || !kinds[item.kind].stacks) continue
      if (supportOf(item, items)?.id !== below) continue
      riders.add(item.id)
      grow(item.id)
    }
  }
  grow(id)
  return riders
}

/** Moves and turns an item. What stands on it comes along. */
export function moveItem(items: readonly Item[], id: string, to: { x?: number; y?: number; turn?: number }): Item[] {
  const from = items.find((i) => i.id === id)
  if (!from) return items as Item[]
  const riders = ridersOf(id, items)
  const moved: Item = {
    ...from,
    x: onFloor(to.x ?? from.x),
    y: onFloor(to.y ?? from.y),
    turn: wrapTurn(to.turn ?? from.turn),
  }
  moved.z = restHeight(moved, items.filter((o) => o.id !== id && !riders.has(o.id)))
  return items.map((o) => {
    if (o.id === id) return moved
    if (!riders.has(o.id)) return o
    const [x, y] = toCell(moved, ...toItem(from, o.x, o.y))
    return { ...o, x: mm(x), y: mm(y), z: mm(o.z + moved.z - from.z), turn: wrapTurn(o.turn + moved.turn - from.turn) }
  })
}

/** Lets things that lost their support, or whose support changed height, stand properly again. */
function settle(items: readonly Item[], loose: Set<string>): Item[] {
  const done = items.filter((i) => !loose.has(i.id))
  for (const item of items.filter((i) => loose.has(i.id)).sort((a, b) => a.z - b.z)) {
    done.push({ ...item, z: restHeight(item, done) })
  }
  return items.map((i) => done.find((d) => d.id === i.id)!)
}

/** Things that would hang in the air come down, for example when what they stand on is lower now. */
export function settleLoose(items: readonly Item[]): Item[] {
  let all = items as Item[]
  for (const { id } of [...items].sort((a, b) => a.z - b.z)) {
    const item = all.find((i) => i.id === id)!
    if (item.z <= 0 || !kinds[item.kind].stacks || supportOf(item, all)) continue
    const under = all.filter((o) => o.id !== id && o.z < item.z)
    all = all.map((i) => (i.id === id ? { ...i, z: restHeight(i, under) } : i))
  }
  return all
}

export function removeItem(items: readonly Item[], id: string): Item[] {
  const riders = ridersOf(id, items)
  return settle(items.filter((i) => i.id !== id), riders)
}

export function resizeItem(items: readonly Item[], id: string, size: Item['size']): Item[] {
  const riders = ridersOf(id, items)
  return settle(
    items.map((i) => {
      const range = kinds[i.kind].range
      if (i.id !== id || !range) return i
      return { ...i, size: size.map((v, k) => mm(Math.min(range[1][k], Math.max(range[0][k], v)))) as Item['size'] }
    }),
    riders,
  )
}

/** A line that shows what an item lined up with. */
export interface Guide {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}
export interface Rect {
  x: number
  y: number
  half: [number, number]
}
export const rectOf = (i: Pick<Item, 'x' | 'y' | 'turn' | 'size'>): Rect => ({
  x: i.x,
  y: i.y,
  half: halfExtent(i.turn, i.size[0], i.size[1]),
})

/**
 * Pulls a footprint onto the edges and centre lines of its neighbours when it is within
 * `pull` metres of them, and onto the grid otherwise.
 */
export function snap(moving: Rect, others: readonly Rect[], pull: number): { x: number; y: number; guides: Guide[] } {
  const near = others.filter((o) => Math.hypot(o.x - moving.x, o.y - moving.y) < 4)
  const along = (axis: 'x' | 'y') => {
    const k = axis === 'x' ? 0 : 1
    let best: { shift: number; at: number; other: Rect } | null = null
    for (const other of near) {
      const pairs = [[0, 0], ...[-1, 1].flatMap((a) => [-1, 1].map((b) => [a, b]))]
      for (const [mine, theirs] of pairs) {
        const at = other[axis] + theirs * other.half[k]
        const shift = at - (moving[axis] + mine * moving.half[k])
        if (Math.abs(shift) <= pull && (!best || Math.abs(shift) < Math.abs(best.shift) - 1e-6)) best = { shift, at, other }
      }
    }
    return best
  }
  const [bx, by] = [along('x'), along('y')]
  const grid = (v: number) => Math.round(v / GRID) * GRID
  const x = mm(bx ? moving.x + bx.shift : grid(moving.x))
  const y = mm(by ? moving.y + by.shift : grid(moving.y))
  const guides: Guide[] = []
  if (bx) {
    guides.push({
      axis: 'x',
      at: bx.at,
      from: Math.min(y - moving.half[1], bx.other.y - bx.other.half[1]),
      to: Math.max(y + moving.half[1], bx.other.y + bx.other.half[1]),
    })
  }
  if (by) {
    guides.push({
      axis: 'y',
      at: by.at,
      from: Math.min(x - moving.half[0], by.other.x - by.other.half[0]),
      to: Math.max(x + moving.half[0], by.other.x + by.other.half[0]),
    })
  }
  return { x, y, guides }
}

/** Walks outward in a spiral from the wanted place until `free` agrees. */
export function freeSpot(item: Item, items: readonly Item[], free: (candidate: Item) => boolean): Item {
  const at = (x: number, y: number) => {
    const placed = { ...item, x: onFloor(x), y: onFloor(y) }
    return { ...placed, z: restHeight(placed, items) }
  }
  const step = Math.max(GRID, Math.min(0.25, Math.min(item.size[0], item.size[1]) * 0.75))
  for (let ring = 0; ring < 28; ring++) {
    const count = Math.max(1, ring * 6)
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI
      const candidate = at(item.x + Math.cos(a) * ring * step, item.y + Math.sin(a) * ring * step)
      if (free(candidate)) return candidate
    }
  }
  return at(item.x, item.y)
}
