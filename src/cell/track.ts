/**
 * One smooth movement of the arm from rest to rest: a curve through joint angles and a clock.
 *
 * The curve is a cubic spline, so speed and acceleration have no steps. The clock speeds up
 * and slows down softly, and its duration is the shortest one in which no joint goes over its
 * speed or acceleration limit and the tool keeps to its own speed limit.
 */
import { distance, toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { linkPoses, toolPoseFrom } from '../kinematics/fk.ts'
import type { RobotModel } from '../kinematics/model.ts'
import { catalog } from '../robots/catalog.ts'
import type { RobotId } from '../robots/models.ts'

/** Datasheets give joint speeds but no joint accelerations, and no process speeds. These are our choice. */
export const ASSUMED = {
  /** Seconds a joint takes to reach the speed that is set. */
  rampUp: 0.5,
  /** Highest speed of the tool in metres per second: on the way, and straight up or down at a part. */
  travel: 1,
  near: 0.25,
  /** Finger speed. The manual of the 2F-85 allows 20 to 150 mm/s. */
  fingers: 0.1,
  /** Seconds to build up or let go of the grip force. */
  settle: 0.3,
}

export interface Track {
  /** Knots of the curve, their place on it, and the second derivatives of the spline there. */
  q: number[][]
  u: number[]
  m: number[][]
  seconds: number
  /** Share of the time spent speeding up, and again slowing down. */
  ramp: number
}

export interface Limits {
  /** Radians per second and per second squared, for each joint. */
  speed: number[]
  accel: number[]
  /** Metres per second. */
  tool: number
}
/** `pace` is the share of the datasheet joint speed that may be used. */
export function limitsOf(robot: RobotId, pace: number, tool: number): Limits {
  const speed = catalog[robot].speeds.value.map((v) => toRad(v) * pace)
  return { speed, accel: speed.map((v) => v / ASSUMED.rampUp), tool }
}

/** Natural spline: second derivatives at the knots, for each joint. */
function bend(q: readonly number[][], u: readonly number[]): number[][] {
  const n = q.length
  const out = q.map((k) => k.map(() => 0))
  if (n < 3) return out
  for (let j = 0; j < q[0].length; j++) {
    const c = new Array<number>(n).fill(0)
    const d = new Array<number>(n).fill(0)
    for (let i = 1; i < n - 1; i++) {
      const [a, b] = [u[i] - u[i - 1], u[i + 1] - u[i]]
      const w = 2 * (a + b) - a * c[i - 1]
      c[i] = b / w
      d[i] = (6 * ((q[i + 1][j] - q[i][j]) / b - (q[i][j] - q[i - 1][j]) / a) - a * d[i - 1]) / w
    }
    for (let i = n - 2; i > 0; i--) out[i][j] = d[i] - c[i] * out[i + 1][j]
  }
  return out
}

/** Angles, and their first and second derivative along the curve, at the place `s`. */
function onCurve({ q, u, m }: Pick<Track, 'q' | 'u' | 'm'>, s: number): [number[], number[], number[]] {
  let i = 0
  while (i < u.length - 2 && u[i + 1] < s) i++
  const h = u[i + 1] - u[i]
  const [a, b] = [(u[i + 1] - s) / h, (s - u[i]) / h]
  return [
    q[i].map((v, j) => a * v + b * q[i + 1][j] + (((a ** 3 - a) * m[i][j] + (b ** 3 - b) * m[i + 1][j]) * h * h) / 6),
    q[i].map((v, j) => (q[i + 1][j] - v) / h + (((3 * b * b - 1) * m[i + 1][j] - (3 * a * a - 1) * m[i][j]) * h) / 6),
    q[i].map((_, j) => a * m[i][j] + b * m[i + 1][j]),
  ]
}

/** Progress, speed and acceleration of the clock, for a time from 0 to 1. */
function clock(t: number, r: number): [number, number, number] {
  const top = 1 / (1 - r)
  if (t > 0.5) {
    const [s, v, a] = clock(1 - t, r)
    return [1 - s, v, -a]
  }
  if (t >= r) return [top * (t - r / 2), top, 0]
  const x = Math.max(0, t) / r
  return [top * r * x ** 3 * (1 - x / 2), top * x * x * (3 - 2 * x), (top * 6 * x * (1 - x)) / r]
}

const RAMPS = [0.5, 0.4, 0.3, 0.2, 0.12]
const SAMPLES = 80

/** Fits a curve through the knots and times it. */
export function makeTrack(model: RobotModel, knots: readonly number[][], limits: Limits): Track {
  const q = knots.map((k) => k.slice())
  const tool = q.map((k) => toolPoseFrom(model, linkPoses(model, k)).pos)
  // Knots are spaced by the time each stretch needs, evened out so that the pace changes softly.
  let gaps = q.slice(1).map((k, i) =>
    Math.max(1e-5, distance(tool[i + 1], tool[i]) / limits.tool, ...k.map((v, j) => Math.abs(v - q[i][j]) / limits.speed[j])),
  )
  for (let pass = 0; pass < 3; pass++) {
    gaps = gaps.map((g, i) => (2 * g + (gaps[i - 1] ?? g) + (gaps[i + 1] ?? g)) / 4)
  }
  const u = [0]
  for (const g of gaps) u.push(u.at(-1)! + g)
  const track: Track = { q, u, m: bend(q, u), seconds: Infinity, ramp: 0.5 }
  const length = u.at(-1)!

  // Speed of the tool along the curve, measured between closely spaced points.
  const pace: number[] = []
  let last: Vec3 | null = null
  for (let i = 0; i <= SAMPLES; i++) {
    const p = toolPoseFrom(model, linkPoses(model, onCurve(track, (length * i) / SAMPLES)[0])).pos
    if (last) pace.push((distance(p, last) * SAMPLES) / length)
    last = p
  }
  for (const ramp of RAMPS) {
    let [byTime, bySquare] = [0, 0]
    for (let i = 0; i <= SAMPLES; i++) {
      const [s, v, a] = clock(i / SAMPLES, ramp)
      const [, d1, d2] = onCurve(track, s * length)
      byTime = Math.max(byTime, (pace[Math.min(SAMPLES - 1, Math.floor(s * SAMPLES))] * length * v) / limits.tool)
      for (let j = 0; j < d1.length; j++) {
        byTime = Math.max(byTime, (Math.abs(d1[j]) * length * v) / limits.speed[j])
        bySquare = Math.max(bySquare, Math.abs(d2[j] * (length * v) ** 2 + d1[j] * length * a) / limits.accel[j])
      }
    }
    // The samples miss the very highest point by a little.
    const seconds = Math.max(0.05, byTime, Math.sqrt(bySquare)) * 1.01
    if (seconds < track.seconds) Object.assign(track, { seconds, ramp })
  }
  return track
}

/** The pose this many seconds after the start. */
export const trackAt = (track: Track, time: number): number[] =>
  onCurve(track, clock(Math.min(1, Math.max(0, time / track.seconds)), track.ramp)[0] * track.u.at(-1)!)[0]

/** The pose at a share of the curve, from 0 to 1, whatever the clock says. */
export const alongTrack = (track: Track, share: number): number[] => onCurve(track, share * track.u.at(-1)!)[0]
