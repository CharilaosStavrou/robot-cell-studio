/**
 * Joint angles for an arm or a leg, from where its palm or sole has to be.
 *
 * The answer depends only on what is asked, never on the pose before, so the same moment of a
 * plan always gives the same pose. An arm has one joint more than it needs. Of all the ways to
 * hold the hand there, it takes the one closest to a pose that is given. A joint that can turn
 * far gives way more easily than one that cannot, which keeps the wrist off its limits.
 */
import type { Pose } from '../kinematics/fk.ts'
import { quatConj, quatFromAxisAngle, quatMul, rotate, rotationError, sub } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import type { HumanoidModel, ToolFrame } from '../kinematics/model.ts'
import { within } from './body.ts'

export interface Limb {
  /** Links from the body outward, starting with the one after `from`. */
  links: number[]
  /** The link that carries it: the pelvis or the chest. */
  from: number
  joints: number[]
  end: ToolFrame
}
export function limbOf(model: HumanoidModel, end: ToolFrame, joints: number[]): Limb {
  const links: number[] = []
  let at = end.link
  const first = model.links.findIndex((l) => l.joint === joints[0])
  for (; at !== model.links[first].parent; at = model.links[at].parent) links.unshift(at)
  return { links, from: at, joints, end }
}
export const legOf = (model: HumanoidModel, side: number) => limbOf(model, model.soles[side], model.groups.legs[side])
export const armOf = (model: HumanoidModel, side: number) => limbOf(model, model.palms[side], model.groups.arms[side])

export interface Solved {
  q: number[]
  /** What is left between the end and where it should be, in metres and radians. */
  off: number
  /** True when a joint is stopped by its limit. */
  stopped: boolean
}

const DONE = 1e-10
const STILL = 1e-8
const ROUNDS = 80
/** Longest step of a joint in one round, in radians. */
const STEP = 0.35

/** What a limb looks like, laid out for speed: each link turned once at rest, with its joint. */
interface Flat {
  n: number
  /** For every link: position (3), rotation at rest (4), axis (3), index of its joint in the limb or -1. */
  links: { p: Vec3; r: Quat; axis: Vec3; joint: number }[]
  min: number[]
  max: number[]
  /** How easily each joint gives way: the square of its range. */
  give: number[]
}
const flats = new WeakMap<Limb, Flat>()
function flatOf(model: HumanoidModel, limb: Limb): Flat {
  let f = flats.get(limb)
  if (!f) {
    const spec = limb.joints.map((j) => model.joints[j])
    f = {
      n: spec.length,
      links: limb.links.map((l) => {
        const { pos, quat, joint } = model.links[l]
        return { p: pos, r: quat, axis: joint === null ? [0, 0, 1] : model.joints[joint].axis, joint: joint === null ? -1 : limb.joints.indexOf(joint) }
      }),
      min: spec.map((j) => j.min),
      max: spec.map((j) => j.max),
      give: spec.map((j) => (spec.length > 6 ? ((j.max - j.min) / 2.5) ** 2 : 1)),
    }
    flats.set(limb, f)
  }
  return f
}

// Room to work in, so that a search does not leave thousands of small lists behind.
const J = new Float64Array(42)
const A = new Float64Array(36)
const e = new Float64Array(6)
const y = new Float64Array(6)
const step = new Float64Array(7)
const pull = new Float64Array(7)
const origin = new Float64Array(21)
const axes = new Float64Array(21)

/** `near` is where the search starts and what an arm stays close to. Both are in the order of `limb.joints`. */
export function solveLimb(model: HumanoidModel, limb: Limb, base: Pose, target: Pose, near: readonly number[]): Solved {
  const { n, links, min, max, give } = flatOf(model, limb)
  const q = near.map((v, i) => Math.min(max[i], Math.max(min[i], v)))
  let off = Infinity
  let best = Infinity
  let held = 0
  for (let round = 0; round < ROUNDS; round++) {
    // Where everything is now, and how the end moves with every joint.
    let [px, py, pz] = base.pos
    let [x, y4, z, w] = base.quat
    for (const l of links) {
      const [a, b, c] = l.p
      const tx = 2 * (y4 * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y4 * a)
      px += a + w * tx + (y4 * tz - z * ty)
      py += b + w * ty + (z * tx - x * tz)
      pz += c + w * tz + (x * ty - y4 * tx)
      let [rx, ry, rz, rw] = l.r
      let nx = w * rx + x * rw + y4 * rz - z * ry, ny = w * ry - x * rz + y4 * rw + z * rx, nz = w * rz + x * ry - y4 * rx + z * rw, nw = w * rw - x * rx - y4 * ry - z * rz
      x = nx; y4 = ny; z = nz; w = nw
      if (l.joint < 0) continue
      const [ux, uy, uz] = l.axis
      const ax = 2 * (y4 * uz - z * uy), ay = 2 * (z * ux - x * uz), az = 2 * (x * uy - y4 * ux)
      const at = 3 * l.joint
      origin[at] = px
      origin[at + 1] = py
      origin[at + 2] = pz
      axes[at] = ux + w * ax + (y4 * az - z * ay)
      axes[at + 1] = uy + w * ay + (z * ax - x * az)
      axes[at + 2] = uz + w * az + (x * ay - y4 * ax)
      const s = Math.sin(q[l.joint] / 2)
      rx = ux * s; ry = uy * s; rz = uz * s; rw = Math.cos(q[l.joint] / 2)
      nx = w * rx + x * rw + y4 * rz - z * ry; ny = w * ry - x * rz + y4 * rw + z * rx; nz = w * rz + x * ry - y4 * rx + z * rw; nw = w * rw - x * rx - y4 * ry - z * rz
      x = nx; y4 = ny; z = nz; w = nw
    }
    const end = within({ pos: [px, py, pz], quat: [x, y4, z, w] }, limb.end)
    const turn = rotationError(end.quat, target.quat)
    for (let k = 0; k < 3; k++) {
      e[k] = target.pos[k] - end.pos[k]
      e[k + 3] = turn[k]
    }
    off = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2] + e[3] * e[3] + e[4] * e[4] + e[5] * e[5])
    for (let i = 0; i < n; i++) {
      const ax = axes[3 * i], ay = axes[3 * i + 1], az = axes[3 * i + 2]
      const dx = end.pos[0] - origin[3 * i], dy = end.pos[1] - origin[3 * i + 1], dz = end.pos[2] - origin[3 * i + 2]
      J[i] = ay * dz - az * dy
      J[7 + i] = az * dx - ax * dz
      J[14 + i] = ax * dy - ay * dx
      J[21 + i] = ax
      J[28 + i] = ay
      J[35 + i] = az
      pull[i] = n > 6 ? near[i] - q[i] : 0
    }
    towards(n, held, off, give)
    // A joint at its limit that would go further stands still, and the others make up for it.
    let now = held
    for (let i = 0; i < n; i++) if ((q[i] <= min[i] + 1e-12 && step[i] < 0) || (q[i] >= max[i] - 1e-12 && step[i] > 0)) now |= 1 << i
    if (now !== held) {
      held = now
      towards(n, held, off, give)
    }
    let longest = 0
    for (let i = 0; i < n; i++) longest = Math.max(longest, Math.abs(step[i]))
    // No closer than before after many rounds: it is out of reach.
    if (round % 16 === 15) {
      if (off > 0.7 * best) break
      best = off
    }
    if (off < DONE && longest < STILL) break
    const k = Math.min(1, STEP / longest)
    let past = false
    for (let i = 0; i < n; i++) {
      const v = q[i] + step[i] * k
      q[i] = v < min[i] ? min[i] : v > max[i] ? max[i] : v
      past ||= q[i] !== v
    }
    // Let go of the joints that were held, now and then: the end may be elsewhere by now.
    if (!past && round % 12 === 11) held = 0
  }
  return { q, off, stopped: q.some((v, i) => v <= min[i] + 1e-9 || v >= max[i] - 1e-9) }
}

/** The step that closes the gap `e`. With a joint to spare, the rest of the freedom goes to `pull`. Joints in `held` stand still. */
function towards(n: number, held: number, off: number, give: number[]) {
  const damp = 1e-10 + 1e-3 * Math.min(1, off * off)
  for (let r = 0; r < 6; r++) {
    let rest = e[r]
    for (let i = 0; i < n; i++) if (!(held & (1 << i))) rest -= J[7 * r + i] * pull[i]
    y[r] = rest
    for (let c = 0; c <= r; c++) {
      let sum = r === c ? damp : 0
      for (let i = 0; i < n; i++) if (!(held & (1 << i))) sum += J[7 * r + i] * J[7 * c + i] * give[i]
      A[6 * r + c] = sum
    }
  }
  // Solves A y = rest for a symmetric positive matrix (Cholesky).
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[6 * i + j]
      for (let k = 0; k < j; k++) s -= A[6 * i + k] * A[6 * j + k]
      A[6 * i + j] = i === j ? Math.sqrt(Math.max(s, 1e-18)) : s / A[6 * j + j]
    }
    for (let k = 0; k < i; k++) y[i] -= A[6 * i + k] * y[k]
    y[i] /= A[6 * i + i]
  }
  for (let i = 5; i >= 0; i--) {
    for (let k = i + 1; k < 6; k++) y[i] -= A[6 * k + i] * y[k]
    y[i] /= A[6 * i + i]
  }
  for (let i = 0; i < n; i++) {
    if (held & (1 << i)) {
      step[i] = 0
      continue
    }
    let sum = 0
    for (let r = 0; r < 6; r++) sum += J[7 * r + i] * y[r]
    step[i] = pull[i] + sum * give[i]
  }
}

/** Where the palm or sole is, seen from the link that carries the limb. */
export function endOf(model: HumanoidModel, limb: Limb, q: readonly number[]): Pose {
  let pose: Pose = { pos: [0, 0, 0], quat: [0, 0, 0, 1] }
  for (const l of limb.links) {
    const link = model.links[l]
    pose = within(pose, link)
    if (link.joint !== null) pose = { pos: pose.pos, quat: quatMul(pose.quat, quatFromAxisAngle(model.joints[link.joint].axis, q[limb.joints.indexOf(link.joint)])) }
  }
  return within(pose, limb.end)
}

/** Where something is, seen from a frame. */
export const seenFrom = (frame: Pose, { pos, quat }: Pose): Pose => {
  const back = quatConj(frame.quat)
  return { pos: rotate(back, sub(pos, frame.pos)), quat: quatMul(back, quat) }
}
