/**
 * Looks for a free way over the floor. A humanoid looks ahead while it walks and turns on the
 * spot at a corner. So it needs a lane as wide as its shoulders along a line, and a circle around
 * it, with the box in front of it, wherever it turns.
 */
import type { Place } from '../cell/check.ts'
import { STAND_RADIUS } from '../cell/check.ts'
import type { Item } from '../cell/items.ts'
import { toRad } from '../kinematics/math.ts'
import type { Point2 } from './body.ts'
import { tidy } from './work.ts'

export interface Girth {
  /** Metres to each side while it walks ahead, and all around while it turns. */
  side: number
  round: number
}
/** What stands on the floor, seen from above. A circle has no sides. */
interface Post {
  x: number
  y: number
  cos: number
  sin: number
  half: [number, number]
  radius: number
}
export type Ground = readonly Post[]
export function groundOf(items: readonly Item[], stand: Place | null, more: readonly { x: number; y: number; radius: number }[] = []): Ground {
  const posts = items.map(({ x, y, turn, size }): Post => ({ x, y, cos: Math.cos(toRad(turn)), sin: Math.sin(toRad(turn)), half: [size[0] / 2, size[1] / 2], radius: 0 }))
  for (const c of [...(stand ? [{ ...stand, radius: STAND_RADIUS }] : []), ...more]) posts.push({ x: c.x, y: c.y, cos: 1, sin: 0, half: [0, 0], radius: c.radius })
  return posts
}
/** Metres from a point to the nearest thing. */
export function roomAt(ground: Ground, x: number, y: number, limit = Infinity): number {
  let best = limit
  for (const p of ground) {
    const [dx, dy] = [x - p.x, y - p.y]
    const u = Math.abs(dx * p.cos + dy * p.sin) - p.half[0]
    const v = Math.abs(dy * p.cos - dx * p.sin) - p.half[1]
    const d = (u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v)) - p.radius
    if (d < best) best = d
  }
  return tidy(best)
}
/** Is there room on both sides all along a line? */
function clear(ground: Ground, [ax, ay]: Point2, [bx, by]: Point2, side: number): boolean {
  const length = Math.hypot(bx - ax, by - ay)
  for (let at = 0; ; ) {
    const t = length ? at / length : 0
    const room = roomAt(ground, ax + (bx - ax) * t, ay + (by - ay) * t)
    if (room < side) return false
    if (at >= length) return true
    at = Math.min(length, at + Math.max(0.02, room - side))
  }
}

const STEP = 0.1
const AROUND = 2.5
/** Metres of way that a turn of 45 degrees is worth. */
const CORNER = 0.35
const WAYS: Point2[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]

/**
 * The corners between two points, or null when there is no way. The first and the last point are
 * taken as they are, because it already stands there or has been checked to fit there.
 */
export function findWay(ground: Ground, from: Point2, to: Point2, girth: Girth): Point2[] | null {
  return clear(ground, from, to, girth.side) ? [] : (aroundCorners(ground, from, to, girth) ?? throughGaps(ground, from, to, girth))
}

/** Straight lines past the corners of what stands there: few turns, as a person would walk. */
function aroundCorners(ground: Ground, from: Point2, to: Point2, { side, round }: Girth): Point2[] | null {
  const off = Math.max(side, round / Math.SQRT2) + 0.02
  const spots: Point2[] = [from, to]
  for (const p of ground) {
    if (Math.min(Math.hypot(p.x - from[0], p.y - from[1]), Math.hypot(p.x - to[0], p.y - to[1])) > 8) continue
    for (const [a, b] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const [u, v] = [a * (p.half[0] + p.radius + off), b * (p.half[1] + p.radius + off)]
      const at: Point2 = [p.x + u * p.cos - v * p.sin, p.y + u * p.sin + v * p.cos]
      if (roomAt(ground, ...at) >= round) spots.push(at)
    }
  }
  const cost = spots.map((_, i) => (i ? Infinity : 0))
  const back = spots.map(() => -1)
  const done = spots.map(() => false)
  for (;;) {
    let at = -1
    spots.forEach((_, i) => !done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at]) && (at = i))
    if (at < 0) return null
    done[at] = true
    if (at === 1) break
    const [x, y] = spots[at]
    const came = back[at] < 0 ? null : Math.atan2(y - spots[back[at]][1], x - spots[back[at]][0])
    spots.forEach(([u, v], i) => {
      if (done[i]) return
      const go = Math.atan2(v - y, u - x)
      const turn = came === null ? 0 : Math.abs(Math.atan2(Math.sin(go - came), Math.cos(go - came)))
      const c = tidy(cost[at] + Math.hypot(u - x, v - y) + (came === null ? 0 : CORNER * (0.5 + turn / (Math.PI / 4))))
      if (c >= cost[i] || !clear(ground, spots[at], spots[i], side)) return
      cost[i] = c
      back[i] = at
    })
  }
  const way: Point2[] = []
  for (let i = back[1]; i > 0; i = back[i]) way.unshift([Math.round(spots[i][0] * 1000) / 1000, Math.round(spots[i][1] * 1000) / 1000])
  return way
}

/** Over a fine grid. Finds the way through places where there is only just room. */
function throughGaps(ground: Ground, from: Point2, to: Point2, { side, round }: Girth): Point2[] | null {
  // Only what stands near the two points can matter.
  const all = [from, to, ...ground.map((p): Point2 => [p.x, p.y]).filter(([x, y]) => Math.min(Math.hypot(x - from[0], y - from[1]), Math.hypot(x - to[0], y - to[1])) < 8)]
  const low = (k: 0 | 1) => Math.floor((Math.min(...all.map((p) => p[k])) - AROUND - from[k]) / STEP)
  const high = (k: 0 | 1) => Math.ceil((Math.max(...all.map((p) => p[k])) + AROUND - from[k]) / STEP)
  const [x0, y0] = [low(0), low(1)]
  const [nx, ny] = [high(0) - x0 + 1, high(1) - y0 + 1]
  const spot = (cell: number): Point2 => [from[0] + (x0 + (cell % nx)) * STEP, from[1] + (y0 + Math.floor(cell / nx)) * STEP]
  const rooms = new Float32Array(nx * ny).fill(NaN)
  const room = (cell: number) => {
    if (Number.isNaN(rooms[cell])) rooms[cell] = roomAt(ground, ...spot(cell), 9)
    return rooms[cell]
  }
  // One state for each place and each way it may look.
  const cost = new Float32Array(nx * ny * 8).fill(Infinity)
  const back = new Int32Array(nx * ny * 8).fill(-1)
  const heap = new Heap()
  const guess = (cell: number) => {
    const [x, y] = spot(cell)
    return Math.hypot(x - to[0], y - to[1])
  }
  const first = -y0 * nx - x0
  const facing = Math.atan2(to[1] - from[1], to[0] - from[0])
  WAYS.forEach(([dx, dy], d) => {
    const turn = Math.abs(Math.atan2(Math.sin(facing - Math.atan2(dy, dx)), Math.cos(facing - Math.atan2(dy, dx))))
    cost[first * 8 + d] = turn * 0.1
    heap.push(tidy(guess(first) + turn * 0.1), first * 8 + d)
  })
  while (heap.size) {
    const [f, state] = heap.pop()
    const cell = state >> 3
    const d = state & 7
    if (f > cost[state] + guess(cell) + 1e-4) continue
    const here = spot(cell)
    if (cell !== first && guess(cell) < 1.5 && room(cell) >= round && clear(ground, here, to, side)) {
      const way = [here]
      for (let s = back[state]; s >= 0; s = back[s]) if (s >> 3 !== cell) way.push(spot(s >> 3))
      return straighten(ground, [from, ...way.reverse(), to], side, round)
    }
    const next = (cell2: number, d2: number, by: number) => {
      const s = cell2 * 8 + d2
      const c = cost[state] + by
      if (c >= cost[s] - 1e-6) return
      cost[s] = c
      back[s] = state
      heap.push(tidy(c + guess(cell2)), s)
    }
    if (cell === first || room(cell) >= round) {
      next(cell, (d + 1) & 7, CORNER)
      next(cell, (d + 7) & 7, CORNER)
    }
    const [dx, dy] = WAYS[d]
    const [x, y] = [(cell % nx) + dx, Math.floor(cell / nx) + dy]
    if (x < 0 || y < 0 || x >= nx || y >= ny) continue
    const ahead = y * nx + x
    if (room(ahead) >= side) next(ahead, d, STEP * Math.hypot(dx, dy))
  }
  return null
}

/** Leaves out every point that is not needed. Corners stay where there is room to turn. */
function straighten(ground: Ground, way: Point2[], side: number, round: number): Point2[] {
  const out: Point2[] = []
  let at = 0
  while (at < way.length - 1) {
    let next = way.length - 1
    while (next > at + 1 && !((next === way.length - 1 || roomAt(ground, ...way[next]) >= round) && clear(ground, way[at], way[next], side))) next--
    if (next < way.length - 1) out.push([Math.round(way[next][0] * 1000) / 1000, Math.round(way[next][1] * 1000) / 1000])
    at = next
  }
  return out
}

/** Width of the widest way between two points, in metres, up to what it needs. For saying why there is none. */
export function widestWay(ground: Ground, from: Point2, to: Point2, girth: Girth): number {
  let [low, high] = [0, 1]
  if (!findWay(ground, from, to, { side: 0.02, round: 0.02 })) return 0
  for (let i = 0; i < 5; i++) {
    const f = (low + high) / 2
    if (findWay(ground, from, to, { side: girth.side * f, round: girth.side * f })) low = f
    else high = f
  }
  return 2 * girth.side * low
}

/** The smallest first. */
class Heap {
  private readonly keys: number[] = []
  private readonly values: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, value: number) {
    const { keys, values } = this
    let i = keys.length
    keys.push(key)
    values.push(value)
    while (i > 0) {
      const up = (i - 1) >> 1
      if (keys[up] <= key) break
      keys[i] = keys[up]
      values[i] = values[up]
      i = up
    }
    keys[i] = key
    values[i] = value
  }
  pop(): [number, number] {
    const { keys, values } = this
    const top: [number, number] = [keys[0], values[0]]
    const [key, value] = [keys.pop()!, values.pop()!]
    const n = keys.length
    if (n) {
      let i = 0
      for (;;) {
        let down = 2 * i + 1
        if (down >= n) break
        if (down + 1 < n && keys[down + 1] < keys[down]) down++
        if (keys[down] >= key) break
        keys[i] = keys[down]
        values[i] = values[down]
        i = down
      }
      keys[i] = key
      values[i] = value
    }
    return top
  }
}
