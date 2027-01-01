/**
 * How a humanoid walks: footsteps along a way, and how the body goes over them.
 *
 * Every foot on the floor has one fixed place. The body is carried from foot to foot along a
 * smooth curve. The curve is the one that a weight on two legs would follow if it was balanced
 * over the standing foot (the linear inverted pendulum that walking robots are planned with), so
 * it leans into a start and sways a little over each foot. That makes it look right. It does not
 * prove that a real robot would keep its balance.
 */
import type { Pose } from '../kinematics/fk.ts'
import { quatFromAxisAngle, quatMul, toRad } from '../kinematics/math.ts'
import { TURN_SPEED } from '../robots/humanoidCatalog.ts'
import type { Point2 } from './body.ts'

/** Something flat on the floor of the cell: metres, and radians that are not wrapped. */
export interface Spot {
  x: number
  y: number
  a: number
}
export type Feet = [Spot, Spot]
export interface Footstep {
  foot: 0 | 1
  from: Spot
  to: Spot
  /** Seconds from the start of the plan to when it leaves the floor, and until it is down again. */
  start: number
  seconds: number
}

export interface Stride {
  /** Metres from the middle of the body to the middle of each foot. */
  half: number
  /** Metres that the body moves with each step, and seconds for it. */
  length: number
  seconds: number
  /** Radians that the body turns with each step, at most, and the shortest time for such a step. */
  turn: number
  quick: number
  /** Metres that a foot is lifted. */
  lift: number
}

/** Share of a step in which both feet are on the floor. */
export const BOTH = 0.22
/** Seconds to shift the weight before the first step and after the last one. */
export const SHIFT = 0.32

/** Starts and ends at rest, without a jerk. */
export const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (10 + t * (6 * t - 15)))
/** The shorter way round. Exactly half a turn always goes to the left, so that the last digit of a sine does not choose. */
export const wrapAngle = (a: number) => {
  const by = Math.atan2(Math.sin(a), Math.cos(a))
  return by < 1e-6 - Math.PI ? by + 2 * Math.PI : by
}
const mix = (a: Spot, b: Spot, t: number): Spot => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: a.a + (b.a - a.a) * t })

/** The two feet of a body that stands at a spot. The left foot comes first. */
export const feetAt = ({ x, y, a }: Spot, half: number): Feet =>
  [1, -1].map((side) => ({ x: x - Math.sin(a) * half * side, y: y + Math.cos(a) * half * side, a })) as Feet
export const between = ([l, r]: Feet): Spot => mix(l, r, 0.5)

/** A place for the body, and the seconds for the step that brings it there when that is not the usual time. */
export interface Tread extends Spot {
  seconds?: number
}
/** Radians per second. */
const TURN = toRad(TURN_SPEED)

/**
 * Places for the body, one for each step, along straight lines. It turns on the spot where it has
 * to. All steps of a turn are alike, and together they take as long as the turning speed says. Only
 * a turn of a few degrees takes longer, because one step has a shortest time.
 */
export function bodySpots(way: readonly Point2[], from: Spot, end: number | null, stride: Stride): Tread[] {
  const out: Tread[] = [from]
  let { a } = from
  const turnTo = (x: number, y: number, to: number) => {
    const by = wrapAngle(to - a)
    const n = Math.ceil(Math.abs(by) / stride.turn - 1e-6)
    const seconds = Math.max(stride.quick, Math.abs(by) / n / TURN)
    for (let i = 1; i <= n; i++) out.push({ x, y, a: a + (by * i) / n, seconds })
    a += by
  }
  way.slice(1).forEach(([x1, y1], i) => {
    const [x0, y0] = way[i]
    const length = Math.hypot(x1 - x0, y1 - y0)
    if (length < 1e-6) return
    turnTo(x0, y0, Math.atan2(y1 - y0, x1 - x0))
    const n = Math.max(1, Math.ceil(length / stride.length - 1e-6))
    for (let k = 1; k <= n; k++) out.push({ x: x0 + ((x1 - x0) * k) / n, y: y0 + ((y1 - y0) * k) / n, a })
  })
  const [x, y] = way.at(-1)!
  if (end !== null) turnTo(x, y, end)
  return out
}

/** Footsteps that follow the body, left and right in turn. The last one brings the feet side by side. */
export function footsteps(spots: readonly Tread[], stride: Stride, start: number): { steps: Footstep[]; end: number } {
  const steps: Footstep[] = []
  if (spots.length < 2) return { steps, end: start }
  const feet = feetAt(spots[0], stride.half)
  // The foot on the side it turns to goes first, so that the feet never cross.
  const bend = spots.map((s) => s.a - spots[0].a).find((d) => Math.abs(d) > 1e-6) ?? 0
  let foot: 0 | 1 = bend > 0 ? 0 : 1
  let time = start + SHIFT
  // One more at the end, for the foot that is still behind.
  for (let i = 1; i <= spots.length; i++) {
    const spot = spots[Math.min(i, spots.length - 1)]
    const to = feetAt(spot, stride.half)[foot]
    const seconds = spot.seconds ?? stride.seconds
    steps.push({ foot, from: feet[foot], to, start: time, seconds: seconds * (1 - BOTH) })
    feet[foot] = to
    foot = foot ? 0 : 1
    time += seconds
  }
  const last = steps.at(-1)!
  return { steps, end: last.start + last.seconds + SHIFT }
}

/** Where both feet are after a number of steps. */
export function feetAfter(first: Feet, steps: readonly Footstep[], count = steps.length): Feet {
  const feet: Feet = [...first]
  for (const s of steps.slice(0, count)) feet[s.foot] = s.to
  return feet
}

const flat = ({ x, y, a }: Spot): Pose => ({ pos: [x, y, 0], quat: quatFromAxisAngle([0, 0, 1], a) })
/** How far the heel comes up when a foot leaves, and the toes before it lands, in radians. */
const TIP = 0.16

/** The sole of a foot at a moment, and whether it stands. */
export function soleAt(first: Feet, steps: readonly Footstep[], foot: 0 | 1, time: number, lift: number): { pose: Pose; stands: boolean } {
  let at = first[foot]
  for (const s of steps) {
    if (s.foot !== foot) continue
    if (time <= s.start) break
    if (time >= s.start + s.seconds) {
      at = s.to
      continue
    }
    const u = (time - s.start) / s.seconds
    const { pos, quat } = flat(mix(s.from, s.to, ease(u)))
    const hump = 16 * u * u * (1 - u) * (1 - u)
    // A foot that goes far comes up higher.
    const far = Math.min(1, 0.55 + Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y))
    pos[2] = lift * far * hump
    const along = Math.cos(s.from.a) * (s.to.x - s.from.x) + Math.sin(s.from.a) * (s.to.y - s.from.y)
    const tip = TIP * Math.max(-1, Math.min(1, along / 0.5)) * Math.sin(2 * Math.PI * u) * hump
    return { pose: { pos, quat: quatMul(quat, quatFromAxisAngle([0, 1, 0], tip)) }, stands: false }
  }
  return { pose: flat(at), stands: true }
}

/** A line through points in time, level before the first and after the last. */
interface Knot {
  t: number
  v: number[]
}
/** The body starts to move this long before its weight has to be elsewhere, and settles as long after. */
export const AHEAD = 0.7

/** How much of the way to the other foot the weight goes. Less than all of it, as with a person. */
const OVER = 0.8

/** Where the weight rests, and which way the body looks, before it is made smooth. */
export function weightKnots(first: Feet, steps: readonly Footstep[]): Knot[] {
  const knots: Knot[] = []
  const put = (t: number, spot: Spot, a: number) => knots.push({ t, v: [spot.x, spot.y, a] })
  const feet: Feet = [...first]
  put(0, between(feet), between(feet).a)
  steps.forEach((s, i) => {
    const [before, next] = [steps[i - 1], steps[i + 1]]
    const middle = between(feet)
    const over = (stand: Spot, m: Spot) => mix(m, stand, OVER)
    const stand = feet[s.foot ? 0 : 1]
    // The middle of the body once this foot is down.
    const after = between(feetAfter(feet, [s]))
    const mid = mix(middle, after, 0.5)
    const rests = before && s.start - (before.start + before.seconds) < 2 * SHIFT
    if (!rests) put(s.start - SHIFT, middle, middle.a)
    const on = { ...over(stand, { ...mid, x: stand.x, y: stand.y }) }
    // Across the way the weight goes most of the way to the standing foot; along it, all of it.
    const side = [-Math.sin(mid.a), Math.cos(mid.a)]
    const aside = (stand.x - mid.x) * side[0] + (stand.y - mid.y) * side[1]
    on.x -= side[0] * aside * (1 - OVER)
    on.y -= side[1] * aside * (1 - OVER)
    put(s.start, on, middle.a)
    put(s.start + s.seconds, on, after.a)
    feet[s.foot] = s.to
    const goesOn = next && next.start - (s.start + s.seconds) < 2 * SHIFT
    if (!goesOn) put(s.start + s.seconds + SHIFT, between(feet), between(feet).a)
  })
  return knots
}

/**
 * The smooth curve through such knots. Each value is an average over the time around it, with the
 * weights of the inverted pendulum, cut off after `AHEAD` seconds. `omega` is the square root of
 * gravity over the height of the centre of mass. Position, speed and acceleration have no steps.
 */
export function smoothAt(knots: readonly Knot[], omega: number, time: number): number[] {
  const W = AHEAD
  const total = (2 * (Math.cosh(omega * W) - 1)) / omega
  const out = new Array<number>(knots[0].v.length).fill(0)
  /** The part between two distances from now, on one side of it, where the line goes from `a` to `b`. */
  const part = (s0: number, s1: number, a: readonly number[], b: readonly number[]) => {
    if (s1 - s0 < 1e-12) return
    const [u0, u1] = [omega * (W - s0), omega * (W - s1)]
    const [c0, c1, h0, h1] = [Math.cosh(u0), Math.cosh(u1), Math.sinh(u0), Math.sinh(u1)]
    const even = (c0 - c1) / omega
    const rising = (s0 * c0 - s1 * c1) / omega + (h0 - h1) / (omega * omega)
    for (let k = 0; k < out.length; k++) {
      const slope = (b[k] - a[k]) / (s1 - s0)
      out[k] += (a[k] - slope * s0) * even + slope * rising
    }
  }
  const valueAt = (t: number, i: number): number[] => {
    // Between knot i and the next one.
    if (i < 0) return knots[0].v
    if (i >= knots.length - 1) return knots.at(-1)!.v
    const [a, b] = [knots[i], knots[i + 1]]
    const k = (t - a.t) / Math.max(1e-9, b.t - a.t)
    return a.v.map((v, n) => v + (b.v[n] - v) * k)
  }
  for (let i = -1; i < knots.length; i++) {
    const lo = i < 0 ? -Infinity : knots[i].t
    const hi = i + 1 < knots.length ? knots[i + 1].t : Infinity
    // Before now.
    let [a, b] = [Math.max(lo, time - W), Math.min(hi, time)]
    if (b > a) part(time - b, time - a, valueAt(b, i), valueAt(a, i))
    // After now.
    ;[a, b] = [Math.max(lo, time), Math.min(hi, time + W)]
    if (b > a) part(a - time, b - time, valueAt(a, i), valueAt(b, i))
  }
  return out.map((v) => v / total)
}
