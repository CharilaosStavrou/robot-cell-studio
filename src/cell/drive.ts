/**
 * How the mobile robot drives. It has two driven wheels in the middle, so it can turn on the
 * spot. It follows straight lines, takes corners in a smooth curve where there is room, and
 * stops and turns on the spot where there is not. Speed rises and falls softly.
 */
import { solid, solidsTouch } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import { gap } from '../collision/gjk.ts'
import { toDeg } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { mirSpecs } from '../robots/catalog.ts'
import { ROBOT, itemSolids, standSolids } from './check.ts'
import type { Place } from './check.ts'
import { DOCK, isMarker } from './dock.ts'
import type { Item } from './items.ts'
import { FLOOR, ridersOf } from './place.ts'
import { carry } from './route.ts'
import type { Point, Pose2 } from './route.ts'

/** The data sheet gives the top speed only. The rest is our choice, on the careful side. */
export const DRIVE = {
  /** Metres per second squared, for speeding up, slowing down, and sideways in a curve. */
  accel: 0.3,
  sideways: 0.5,
  /** Radians per second, and per second squared. */
  spin: 1,
  spinUp: 1,
  /** Seconds over which every change of speed is spread. */
  soft: 0.4,
  /** Metres before a corner where a curve starts, at most. */
  corner: 0.8,
  /** Metres kept to everything. */
  clear: 0.02,
}
/** A curve tighter than this is a turn on the spot instead. */
const MIN_RADIUS = 0.35
const MAX_BEND = 2.2
const DT = 0.05

/** One stretch without a stop, or one turn on the spot. */
export interface Motion {
  kind: 'drive' | 'turn'
  seconds: number
  /** Poses every `dt` seconds. The last one is exactly the end. */
  dt: number
  poses: Pose2[]
  /** For each pose: the last point passed, and the corner it is curving round, if any. */
  after: number[]
  corner: (number | null)[]
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const ease = (u: number) => u * u * (3 - 2 * u)

/** Speed over the distance `length`: never above `cap`, from rest to rest. Returns the distance at every `dt`. */
export function paced(length: number, cap: (s: number) => number, accel: number): number[] {
  const n = Math.max(40, Math.ceil(length / 0.01))
  const ds = length / n
  const v = Array.from({ length: n + 1 }, (_, i) => cap(i * ds))
  v[0] = v[n] = 0
  for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * accel * ds))
  for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * accel * ds))
  const t = [0]
  for (let i = 1; i <= n; i++) t.push(t[i - 1] + (2 * ds) / (v[i] + v[i - 1]))
  const fine = 0.01
  const window = Math.round(DRIVE.soft / fine)
  const count = Math.ceil(t[n] / fine)
  // Averaging the place over a short time turns every step in acceleration into a slope.
  const sum = [0]
  let k = 0
  for (let i = 0; i <= count + window; i++) {
    const at = i * fine
    while (k < n - 1 && t[k + 1] < at) k++
    const share = Math.min(1, (at - t[k]) / (t[k + 1] - t[k]))
    // Speed changes evenly with time between two knots.
    const step = (t[k + 1] - t[k]) * (v[k] * share + ((v[k + 1] - v[k]) * share * share) / 2)
    sum.push(sum[i] + Math.min(length, k * ds + step))
  }
  const smooth = (i: number) => (sum[Math.min(sum.length - 1, i + 1)] - sum[Math.max(0, i + 1 - window)]) / window
  const out: number[] = []
  const every = Math.round(DT / fine)
  for (let i = 0; i < count + window; i += every) out.push(smooth(i))
  out.push(length)
  return out
}

/** Distance from the corner to the start of a curve of length one, for a bend by `angle`. */
function curveShape(angle: number): number {
  const n = 60
  let chord = 0
  for (let i = 0; i < n; i++) chord += Math.cos(angle * (ease((i + 0.5) / n) - 0.5)) / n
  return chord / (2 * Math.cos(angle / 2))
}

interface Spot {
  s: number
  x: number
  y: number
  /** Radians, not wrapped. */
  a: number
  bend: number
  after: number
  corner: number | null
}

export interface Choices {
  /** Corners to take by stopping and turning on the spot. */
  tight?: ReadonlySet<number>
  /** Turns on the spot that go the long way round. */
  long?: ReadonlySet<number>
}

/** The movements from one point of the path to a later one. Every stop in between ends a movement. */
export function motionsBetween(nodes: readonly Point[], from: number, to: number, turn: number, { tight, long }: Choices = {}): { motions: Motion[]; ends: number[] } {
  // Points in the same place count as one.
  const at = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter(
    (i, k) => k === 0 || i === to || Math.hypot(nodes[i].x - nodes[i - 1].x, nodes[i].y - nodes[i - 1].y) > 0.01,
  )
  const motions: Motion[] = []
  /** For every movement: the point it ends at. */
  const ends: number[] = []
  let heading = (turn * Math.PI) / 180
  let spots: Spot[] = []

  const spin = (node: number, by: number) => {
    if (Math.abs(by) < 0.002) {
      heading += by
      return
    }
    const angle = long?.has(node) ? by - Math.sign(by) * 2 * Math.PI : by
    const { x, y } = nodes[node]
    const way = paced(Math.abs(angle), () => DRIVE.spin, DRIVE.spinUp)
    const poses = way.map((a) => ({ x, y, turn: toDeg(heading + Math.sign(angle) * a) }))
    motions.push({ kind: 'turn', seconds: (way.length - 1) * DT, dt: DT, poses, after: way.map(() => node), corner: way.map(() => null) })
    ends.push(node)
    heading += angle
  }
  const line = (length: number, after: number) => {
    const { x, y, s } = spots.at(-1)!
    const n = Math.max(1, Math.ceil(length / 0.02))
    for (let i = 1; i <= n; i++) {
      const d = (length * i) / n
      spots.push({ s: s + d, x: x + Math.cos(heading) * d, y: y + Math.sin(heading) * d, a: heading, bend: 0, after, corner: null })
    }
  }
  const curve = (length: number, angle: number, node: number) => {
    const n = Math.max(8, Math.ceil(length / 0.01))
    const ds = length / n
    let { x, y } = spots.at(-1)!
    const { s } = spots.at(-1)!
    for (let i = 1; i <= n; i++) {
      const mid = heading + angle * ease((i - 0.5) / n)
      x += Math.cos(mid) * ds
      y += Math.sin(mid) * ds
      const u = i / n
      spots.push({ s: s + i * ds, x, y, a: heading + angle * ease(u), bend: (Math.abs(angle) * 6 * u * (1 - u)) / length, after: u < 0.5 ? node - 1 : node, corner: node })
    }
    heading += angle
  }
  const drive = (node: number) => {
    const length = spots.at(-1)!.s
    if (length > 1e-6) {
      const slow = nodes[node].stop?.marker ? length - DOCK.length : Infinity
      const caps = spots.map((p) => (p.s > slow ? DOCK.speed : p.bend > 1e-6 ? Math.min(DRIVE.spin / p.bend, Math.sqrt(DRIVE.sideways / p.bend)) : Infinity))
      // Slow enough a little before and after the curve too, because speed is averaged over time.
      const calm = spots.map((p, i) => {
        let low = Infinity
        for (let k = i; k >= 0 && p.s - spots[k].s < 0.25; k--) low = Math.min(low, caps[k])
        for (let k = i; k < spots.length && spots[k].s - p.s < 0.25; k++) low = Math.min(low, caps[k])
        return Math.min(low, mirSpecs.speed.value)
      })
      let k = 0
      const find = (s: number) => {
        if (spots[k].s > s) k = 0
        while (k < spots.length - 2 && spots[k + 1].s <= s) k++
        return k
      }
      const way = paced(length, (s) => Math.min(calm[find(s)], calm[k + 1]), DRIVE.accel)
      const there = way.map((s) => {
        const [a, b] = [spots[find(s)], spots[k + 1]]
        const t = Math.min(1, (s - a.s) / (b.s - a.s))
        return { pose: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, turn: toDeg(a.a + (b.a - a.a) * t) }, spot: b }
      })
      motions.push({
        kind: 'drive', seconds: (way.length - 1) * DT, dt: DT, poses: there.map((p) => p.pose),
        after: there.map((p) => p.spot.after), corner: there.map((p) => p.spot.corner),
      })
      ends.push(node)
    }
    spots = []
  }

  let trimmed = 0
  for (let k = 1; k < at.length; k++) {
    const [a, b, c] = [nodes[at[k - 1]], nodes[at[k]], nodes[at[k + 1]]]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    const way = Math.atan2(b.y - a.y, b.x - a.x)
    if (length > 0.01 && !spots.length) {
      spin(at[k - 1], wrap(way - heading))
      spots = [{ s: 0, x: a.x, y: a.y, a: heading, bend: 0, after: at[k - 1], corner: null }]
    }
    if (length <= 0.01) continue
    const next = c && Math.hypot(c.x - b.x, c.y - b.y)
    const bend = c ? wrap(Math.atan2(c.y - b.y, c.x - b.x) - way) : 0
    let start = 0
    let curved = 0
    if (c && !b.stop && next! > 0.01) {
      if (Math.abs(bend) > 0.002 && Math.abs(bend) <= MAX_BEND && !tight?.has(at[k])) {
        const shape = curveShape(bend)
        start = Math.min(DRIVE.corner, length * 0.48, next! * 0.48)
        curved = start / shape
        if (curved / (1.5 * Math.abs(bend)) < MIN_RADIUS) start = curved = 0
      }
    }
    line(length - trimmed - start, at[k - 1])
    trimmed = start
    if (curved) curve(curved, bend, at[k])
    else if (!c || b.stop || Math.abs(bend) > 0.002) drive(at[k])
  }
  return { motions, ends }
}

/** Where the robot is, this many seconds after the start of a movement. */
export function poseAt({ poses, dt }: Pick<Motion, 'poses' | 'dt'>, time: number): Pose2 {
  const at = Math.min(poses.length - 1, Math.max(0, time / dt))
  const i = Math.min(poses.length - 2, Math.floor(at))
  if (i < 0) return poses[0]
  const [a, b, t] = [poses[i], poses[i + 1], at - i]
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, turn: a.turn + (b.turn - a.turn) * t }
}

export interface Bump {
  /** What is in the way: an item, or ROBOT for the stand. */
  id: string
  /** True when it is not the robot itself but what stands on top. */
  load: boolean
  pose: Pose2
  after: number
  corner: number | null
}
/** The closest the robot came to something, in metres. */
export interface Tight {
  gap: number
  id: string
}
/** Room on each side in the corridor MiR asks for in the default setup, and with muted protective fields. */
const beside = (width: number) => (width / 1000 - 0.58) / 2
export const CORRIDOR = beside(mirSpecs.corridor.value)
export const CORRIDOR_MUTED = beside(mirSpecs.corridorMuted.value)

/** Checks a movement with everything on top against everything that stands still. */
export function bumpOn(motion: Motion, mir: Item, items: readonly Item[], place: Place, markers: readonly Item[] = []): { bump: Bump | null; tight: Tight | null } {
  const riders = ridersOf(mir.id, items)
  const mine = items.filter((i) => i.id === mir.id || riders.has(i.id))
  const still: { id: string; solids: Solid[] }[] = [
    ...items.filter((i) => i.id !== mir.id && !riders.has(i.id)).map((i) => ({ id: i.id, solids: itemSolids(i) })),
    { id: ROBOT, solids: standSolids(place) },
    ...markers.map((m) => ({ id: m.id, solids: itemSolids(m) })),
  ]
  let tight: Tight | null = null
  let last: Pose2 | null = null
  for (const [i, pose] of motion.poses.entries()) {
    // The farthest corner is half a metre out, so one degree moves it by 9 mm.
    if (last && i < motion.poses.length - 1 && Math.hypot(pose.x - last.x, pose.y - last.y) + Math.abs(pose.turn - last.turn) * 0.009 < 0.02) continue
    // Fast stretches are spaced wider than the clearance, so what lies between is checked too.
    const steps = last ? Math.max(1, Math.ceil(Math.hypot(pose.x - last.x, pose.y - last.y) / 0.035)) : 1
    for (let k = 1; k <= steps; k++) {
      const from = last ?? pose
      const t = k / steps
      const here = { x: from.x + (pose.x - from.x) * t, y: from.y + (pose.y - from.y) * t, turn: from.turn + (pose.turn - from.turn) * t }
      for (const item of carry(mine, mir.id, here)) {
        for (const s of itemSolids(item)) {
          for (const o of still) {
            for (const other of o.solids) {
              if (!solidsTouch(s, other, CORRIDOR)) continue
              const room = gap(s.points, other.points, CORRIDOR)
              if (room < DRIVE.clear) {
                return { bump: { id: o.id, load: item.id !== mir.id, pose: here, after: motion.after[i], corner: motion.corner[i] }, tight }
              }
              // MiR gives the corridor for driving along it, and no value for a turn on the spot.
              if (motion.kind === 'drive' && !isMarker(o.id) && (!tight || room < tight.gap)) tight = { gap: room, id: o.id }
            }
          }
        }
      }
    }
    last = pose
  }
  return { bump: null, tight }
}

/** A box along the floor from `a` to `b`, as wide as the robot and its load. */
function lane(a: Pose2 | Point, b: Pose2 | Point, half: [number, number], top: number): Solid {
  const way = Math.atan2(b.y - a.y, b.x - a.x)
  const [c, s] = [Math.cos(way), Math.sin(way)]
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const points = [[-half[0], -half[1]], [length + half[0], -half[1]], [length + half[0], half[1]], [-half[0], half[1]]]
  return solid(points.flatMap(([u, v]) => [0.001, top].map((z): Vec3 => [a.x + u * c - v * s, a.y + u * s + v * c, z])))
}

/**
 * Looks for a free way between two points: over a grid of spots where the robot could turn on
 * the spot, then with as few corners as possible. Returns the points in between, or null.
 * `arrive` asks for a heading at the end, in degrees.
 */
export function freeWay(from: Point, to: Point, arrive: number | null, mir: Item, items: readonly Item[], place: Place, more: readonly Solid[] = []): { x: number; y: number }[] | null {
  const riders = ridersOf(mir.id, items)
  const top = Math.max(...items.filter((i) => i.id === mir.id || riders.has(i.id)).map((i) => i.z + i.size[2]))
  const still = [...items.filter((i) => i.id !== mir.id && !riders.has(i.id)).flatMap((i) => itemSolids(i)), ...standSolids(place), ...more]
  const free = (s: Solid) => !still.some((o) => solidsTouch(s, o, 0.03))
  const half: [number, number] = [mir.size[0] / 2, mir.size[1] / 2]
  const round = Math.hypot(...half)
  const canTurn = (x: number, y: number) =>
    free(solid(Array.from({ length: 24 }, (_, i): Vec3 => [x + round * Math.cos((i * Math.PI) / 6), y + round * Math.sin((i * Math.PI) / 6), i < 12 ? 0.001 : top])))
  const clear = (a: { x: number; y: number }, b: { x: number; y: number }) => free(lane(a as Point, b as Point, half, top))

  const step = 0.2
  const around = [from, to, ...items.filter((i) => Math.hypot(i.x - from.x, i.y - from.y) < 12)]
  const low = (k: 'x' | 'y') => Math.max(-FLOOR, Math.min(...around.map((p) => p[k])) - 2.5)
  const high = (k: 'x' | 'y') => Math.min(FLOOR, Math.max(...around.map((p) => p[k])) + 2.5)
  const [x0, y0] = [Math.ceil(low('x') / step), Math.ceil(low('y') / step)]
  const [nx, ny] = [Math.floor(high('x') / step) - x0 + 1, Math.floor(high('y') / step) - y0 + 1]
  const spot = (i: number) => ({ x: (x0 + (i % nx)) * step, y: (y0 + Math.floor(i / nx)) * step })
  const open = new Map<number, boolean>()
  const isOpen = (i: number) => {
    if (!open.has(i)) open.set(i, canTurn(spot(i).x, spot(i).y))
    return open.get(i)!
  }
  // The last stretch: straight in with the wanted heading, or from anywhere near.
  const gates: { x: number; y: number }[] =
    arrive === null
      ? [to]
      : [0.6, 0.8, 1, 1.3, 1.6, 2, 2.5].map((d) => ({ x: to.x - Math.cos((arrive * Math.PI) / 180) * d, y: to.y - Math.sin((arrive * Math.PI) / 180) * d }))
          .filter((g) => canTurn(g.x, g.y) && clear(g, to))
  const cost = new Map<number, number>()
  const back = new Map<number, number>()
  const done = new Set<number>()
  const near = 2.6
  const all = nx * ny
  const queue: [number, number][] = []
  const guess = (p: { x: number; y: number }) => Math.hypot(p.x - to.x, p.y - to.y)
  for (let i = 0; i < all; i++) {
    const p = spot(i)
    const d = Math.hypot(p.x - from.x, p.y - from.y)
    if (d > near || !isOpen(i) || !clear(from, p)) continue
    cost.set(i, d)
    queue.push([d + guess(p), i])
  }
  while (queue.length) {
    let best = 0
    for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[best][0]) best = i
    const [, at] = queue.splice(best, 1)[0]
    if (done.has(at)) continue
    done.add(at)
    const p = spot(at)
    const gate = gates.find((g) => Math.hypot(g.x - p.x, g.y - p.y) < (arrive === null ? near : 0.6) && clear(p, g))
    if (gate) {
      const way = [...(gate === to ? [] : [gate]), p]
      for (let i = back.get(at); i !== undefined; i = back.get(i)) way.push(spot(i))
      return straighten([from, ...way.reverse(), to], clear, gate === to ? 0 : 1)
    }
    const [cx, cy] = [at % nx, Math.floor(at / nx)]
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const [x, y] = [cx + dx, cy + dy]
      if (x < 0 || y < 0 || x >= nx || y >= ny) continue
      const next = y * nx + x
      const c = cost.get(at)! + Math.hypot(dx, dy) * step
      if (done.has(next) || c >= (cost.get(next) ?? Infinity) || !isOpen(next)) continue
      cost.set(next, c)
      back.set(next, at)
      queue.push([c + guess(spot(next)), next])
    }
  }
  return null
}

/** Leaves out every point that is not needed. The last `keep` before the end stay. */
function straighten(way: { x: number; y: number }[], clear: (a: { x: number; y: number }, b: { x: number; y: number }) => boolean, keep: number) {
  const out = [way[0]]
  const end = way.length - 1 - keep
  let at = 0
  while (at < end) {
    let next = end
    while (next > at + 1 && !clear(way[at], way[next])) next--
    out.push(way[next])
    at = next
  }
  return [...out.slice(1), ...way.slice(end + 1)].slice(0, -1).map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }))
}
