/**
 * The same checks as `firstHit`, for a body that moves in small steps.
 *
 * It remembers how far apart two things were when they were last measured. As long as both
 * together have moved less than that, they cannot have met, so there is nothing to measure
 * again. Nothing is left out: every pair is known to be farther apart than its margin at every look.
 */
import type { Solid } from '../collision/arm.ts'
import { gap } from '../collision/gjk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { quatConj, quatMul, rotate, sub } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { HumanoidModel } from '../kinematics/model.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyPoses } from './body.ts'
import type { BodyPose } from './body.ts'
import { CLEARANCE, boxSolid, handLinks, legLinks } from './check.ts'
import type { Hit, Load, Thing } from './check.ts'
import { SELF_MARGIN, bodySolids } from './touch.ts'
import type { BodySolids } from './touch.ts'

/** Distances are measured up to here. Farther apart, the balls around both are close enough. */
const FAR = 0.12

const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** Metres that no point within `radius` of the middle has moved more than, between two poses. */
const moved = (a: Pose, b: Pose, ca: Vec3, cb: Vec3, radius: number) => {
  const dot = Math.abs(a.quat[0] * b.quat[0] + a.quat[1] * b.quat[1] + a.quat[2] * b.quat[2] + a.quat[3] * b.quat[3])
  return apart(ca, cb) + 2 * Math.acos(Math.min(1, dot)) * radius + 1e-6
}

export class Lookout {
  private readonly model: HumanoidModel
  private readonly things: readonly Thing[]
  private readonly links
  private readonly feet: Set<number>
  private readonly legs: Set<number>
  /** The palm that carries a finger, or the pelvis: two fingers of one hand are followed from their palm. */
  private readonly anchor: number[]
  /** What is still between two things for sure: pairs of links, links and things, box and links, box and things, links and the floor. */
  private readonly self: Float64Array
  private readonly near: Float64Array
  private readonly boxLinks: Float64Array
  private readonly boxThings: Float64Array
  private readonly floor: Float64Array
  private last: { poses: Pose[]; solids: BodySolids; root: Pose; box: Pose | null } | null = null

  constructor(id: HumanoidId, things: readonly Thing[]) {
    this.model = humanoids[id]
    this.things = things
    this.links = handLinks(id)
    this.legs = legLinks(id)
    this.feet = new Set(this.model.soles.map((s) => s.link))
    const n = this.model.links.length
    const palms = this.model.palms.map((p) => p.link)
    this.anchor = this.model.links.map((_, i) => {
      for (let k = i; k >= 0; k = this.model.links[k].parent) if (palms.includes(k)) return k
      return 0
    })
    this.self = new Float64Array(this.model.selfPairs.length)
    this.near = new Float64Array(n * things.length)
    this.boxLinks = new Float64Array(n)
    this.boxThings = new Float64Array(things.length)
    this.floor = new Float64Array(n)
  }

  /**
   * `stride` is how far a foot may have come since the look before. Half of it is added to the
   * distance that legs keep, so that a fast foot does not get past something between two looks.
   */
  look(body: BodyPose, load: Load | null, near: ReadonlySet<string>, nearMargin: number, stride = 0, margin = CLEARANCE): Hit | null {
    const { model, things, last } = this
    const poses = bodyPoses(model, body)
    const solids = bodySolids(model, poses)
    const { middle, radius, links } = solids
    const n = links.length
    if (last) {
      const [back, before] = [quatConj(body.root.quat), quatConj(last.root.quat)]
      const own = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        // Seen from the pelvis for the body itself, and in the cell for everything else.
        const [a, b] = [rotate(before, sub(last.solids.middle[i], last.root.pos)), rotate(back, sub(middle[i], body.root.pos))]
        own[i] = moved({ pos: a, quat: quatMul(before, last.poses[i].quat) }, { pos: b, quat: quatMul(back, poses[i].quat) }, a, b, radius[i])
        const far = moved(last.poses[i], poses[i], last.solids.middle[i], middle[i], radius[i])
        for (let t = 0; t < things.length; t++) this.near[i * things.length + t] -= far
        this.floor[i] -= far
      }
      // The same, seen from the palm.
      const inHand = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const palm = this.anchor[i]
        if (palm === 0 || palm === i) continue
        const [p, q] = [last.poses[palm], poses[palm]]
        const [u, v] = [quatConj(p.quat), quatConj(q.quat)]
        const [a, b] = [rotate(u, sub(last.solids.middle[i], p.pos)), rotate(v, sub(middle[i], q.pos))]
        inHand[i] = moved({ pos: a, quat: quatMul(u, last.poses[i].quat) }, { pos: b, quat: quatMul(v, poses[i].quat) }, a, b, radius[i])
      }
      model.selfPairs.forEach(([a, b], p) => {
        const by = this.anchor[a] !== 0 && this.anchor[a] === this.anchor[b] ? inHand : own
        this.self[p] -= by[a] + by[b]
      })
      if (load && last.box) {
        const reach = Math.hypot(...load.size)
        const by = moved(last.box, load.at, last.box.pos, load.at.pos, reach)
        for (let t = 0; t < things.length; t++) this.boxThings[t] -= by
        const [a, b] = [rotate(before, sub(last.box.pos, last.root.pos)), rotate(back, sub(load.at.pos, body.root.pos))]
        const mine = moved({ pos: a, quat: quatMul(before, last.box.quat) }, { pos: b, quat: quatMul(back, load.at.quat) }, a, b, reach)
        for (let i = 0; i < n; i++) this.boxLinks[i] -= mine + own[i]
      } else {
        this.boxThings.fill(0)
        this.boxLinks.fill(0)
      }
    }
    this.last = { poses, solids, root: body.root, box: load?.at ?? null }

    for (let p = 0; p < model.selfPairs.length; p++) {
      if (this.self[p] >= SELF_MARGIN) continue
      const [a, b, pieces] = model.selfPairs[p]
      const balls = apart(middle[a], middle[b]) - radius[a] - radius[b]
      this.self[p] = balls >= FAR ? balls : pieces ? Math.min(FAR, ...pieces.map(([i, j]) => between(links[a][i], links[b][j]))) : closest(links[a], links[b])
      if (this.self[p] < SELF_MARGIN) return { what: 'self', links: [a, b] }
    }
    const { hands, forearms } = this.links
    for (let i = 0; i < n; i++) {
      if (!links[i].length) continue
      const hand = hands.has(i)
      const legs = this.legs.has(i) ? margin + stride / 2 : margin
      if (!this.feet.has(i)) {
        const least = hand && near.has('') ? nearMargin : margin
        if (this.floor[i] < least) {
          const ball = middle[i][2] - radius[i]
          this.floor[i] = ball >= FAR ? ball : Math.min(...links[i].flatMap((s) => (s.center[2] - s.radius >= FAR ? [FAR] : s.points.map((q) => q[2]))))
          if (this.floor[i] < least) return { what: 'floor', link: i }
        }
      }
      for (let t = 0; t < things.length; t++) {
        const at = i * things.length + t
        const least = hand && near.has(things[t].id) ? nearMargin : legs
        if (this.near[at] >= least) continue
        const { box, solids: pieces } = things[t]
        const away = Math.hypot(...middle[i].map((v, k) => Math.max(box.low[k] - v, 0, v - box.high[k]))) - radius[i]
        this.near[at] = away >= FAR ? away : closest(links[i], pieces)
        if (this.near[at] < least) return { what: 'thing', id: things[t].id, link: i }
      }
    }
    if (!load) return null
    const box = boxSolid(load.size, load.at)
    for (let i = 0; i < n; i++) {
      const least = hands.has(i) || forearms.has(i) ? 0 : SELF_MARGIN
      if (!links[i].length || this.boxLinks[i] > least) continue
      const balls = apart(middle[i], box.center) - radius[i] - box.radius
      this.boxLinks[i] = balls >= FAR ? balls : closest(links[i], [box])
      if (this.boxLinks[i] < least || (least === 0 && this.boxLinks[i] <= 0)) return { what: 'box-body', link: i }
    }
    for (let t = 0; t < things.length; t++) {
      const { id, solids: pieces } = things[t]
      const least = load.on === id || near.has(id) ? nearMargin : margin
      if (this.boxThings[t] >= least) continue
      this.boxThings[t] = closest([box], pieces)
      if (this.boxThings[t] < least) return { what: 'box-thing', id }
    }
    if (load.on === undefined && box.points.some((p) => p[2] < margin)) return { what: 'box-floor' }
    return null
  }
}

/** Metres between two pieces, or `FAR` when it is more. */
function between(a: Solid, b: Solid): number {
  if (apart(a.center, b.center) - a.radius - b.radius >= FAR) return FAR
  for (const [ball, { low, high }] of [[a, b], [b, a]]) {
    if (low && high && Math.hypot(...ball.center.map((v, k) => Math.max(low[k] - v, 0, v - high[k]))) - ball.radius >= FAR) return FAR
  }
  return gap(a.points, b.points, FAR)
}
function closest(a: readonly Solid[], b: readonly Solid[]): number {
  let best = FAR
  for (const p of a) for (const q of b) best = Math.min(best, between(p, q))
  return best
}
