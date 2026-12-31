/**
 * Plans one job for a humanoid: walk to a box, lift it with both hands, carry it and put it down.
 *
 * It looks for a way to stand and hold at each end, puts the movements in a row, and then goes
 * through the very plan that will play in small steps. Whatever is wrong there means that the
 * next way is tried. A plan that touches something, tips over or breaks a limit is never returned.
 */
import type { Place } from '../cell/check.ts'
import type { Item } from '../cell/items.ts'
import { weightOf } from '../cell/items.ts'
import type { Pose } from '../kinematics/fk.ts'
import { quatFromAxisAngle, quatMul, toRad } from '../kinematics/math.ts'
import type { Pair } from '../kinematics/model.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { Point2 } from './body.ts'
import { BALANCE, CLEARANCE, balance, boxThing, firstHit, handLinks, thingsOf } from './check.ts'
import type { Hit, Load, Thing } from './check.ts'
import { SHIFT, bodySpots, ease, feetAt, footsteps } from './gait.ts'
import type { Spot } from './gait.ts'
import { solveLimb } from './limb.ts'
import { BENDS, boxBetween, chestOf, flare, hanging, holding, limbsOf, manners, openAt, palmsAt, poseAt } from './plan.ts'
import type { ArmPhase, Grip, HumanoidPlan, Opening, Moment, Posture, Stage } from './plan.ts'
import { holdsOf, standAt } from './stance.ts'
import type { Hold, Stance } from './stance.ts'

export interface CarryInput {
  robot: HumanoidId
  start: Spot
  items: Item[]
  /** The stand of the arm, when there is one. */
  stand: Place | null
  box: string
  /** Where the box goes, and what it comes to stand on. */
  goal: Item
  onto: string
  /** Corners of the way from the start to in front of the box, from there to in front of the goal, and how far it backs off at the end. */
  ways: [Point2[], Point2[]]
}

/** Metres that it steps back from a table before it turns, and that it turns away from it. */
const BACK = 0.45
/** Metres that the palms are aside of the box and above their place on it, before they come down and close. The widest that works is taken. */
const OPENINGS: Opening[] = [[0.08, 0.1], [0.07, 0.05], [0.06, 0.02], [0.045, 0]]
/** Seconds: to bring the hands up on the way, to reach, to close the palms, for the grip to build up, to lift, to stand up again. */
const TAKES = { ready: 1.1, reach: 1.5, close: 1.1, settle: 0.3, lift: 2, rise: 1.5 }
/** Leaning ahead a little while it walks. */
const WALKING: Posture = [0, 0, 0.03, 0.03, 0, 1]

/** Taller than it walks, with the knees almost straight. */
export const standing = (robot: HumanoidId): Posture => [0, -manners[robot].taller, 0.01, 0.01, 0, 1]

const poseOf = (i: Pick<Item, 'x' | 'y' | 'z' | 'turn'>): Pose => ({ pos: [i.x, i.y, i.z], quat: quatFromAxisAngle([0, 0, 1], toRad(i.turn)) })

interface Lean {
  drop: number
  pelvis: number
  waist: number
  head: number
}
/** Postures from upright to a deep squat, the easiest first. */
const leans: Lean[] = [0, 0.04, 0.09, 0.14, 0.2, 0.28, 0.36, 0.44, 0.52]
  .flatMap((drop) =>
    [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1, 1.15, 1.3].flatMap((waist) =>
      (waist < 0.25 ? [0] : [0, 0.2, 0.35]).map((pelvis) => ({ drop, pelvis, waist, head: Math.max(0, 0.45 - (waist + pelvis) * 0.35) })),
    ),
  )
  .sort((a, b) => effort(a) - effort(b))
function effort({ drop, pelvis, waist }: Lean): number {
  const lean = pelvis + waist
  return 2.2 * drop + 0.55 * lean + 1.2 * Math.max(0, drop - 0.3) + 0.6 * Math.max(0, lean - 0.9) + 0.4 * Math.abs(drop * 2 - lean)
}

export interface Way {
  spot: Spot
  stance: Stance
  open: Stance
  opening: Opening
  lean: Lean
}

/** Radians that every arm joint keeps from its limits while it holds something. At a limit the elbow would jerk out. */
const SPARE = 0.03
const armRoom = (robot: HumanoidId, arms: Pair<number[]>): number => {
  const { joints, groups } = humanoids[robot]
  return Math.min(...arms.flatMap((q, side) => q.map((v, i) => Math.min(v - joints[groups.arms[side][i]].min, joints[groups.arms[side][i]].max - v))))
}

/** Can it walk up to a spot without its legs or body touching something? The arms are looked at later. */
function canArrive(robot: HumanoidId, spot: Spot, things: readonly Thing[]): boolean {
  const s = new Script(robot, { ...spot, x: spot.x - Math.cos(spot.a) * BACK, y: spot.y - Math.sin(spot.a) * BACK }, WALKING)
  const arms = holding(robot)
  s.plan.arms = [{ kind: 'free', start: 0, seconds: 1, from: arms, to: arms }]
  const end = s.walk(backOff(spot, BACK, manners[robot].stride.length).reverse(), 0)
  for (let t = SHIFT; t < end; t += 0.06) {
    const hit = firstHit(robot, poseAt(s.plan, t), things, null)
    if (hit?.what === 'thing' && !armLinks(robot).has(hit.link)) return false
  }
  return true
}
const armLinks = (robot: HumanoidId) => {
  const { hands, forearms } = handLinks(robot)
  return new Set([...hands, ...forearms])
}

/** The easiest ways to stand with both palms on a box that is at rest, looking along `a`. */
export function* waysToStand(robot: HumanoidId, box: Item, hold: Hold, a: number, things: readonly Thing[], on: string): Generator<Way> {
  const at = poseOf(box)
  const load: Load = { size: box.size, weight: weightOf(box), at, on }
  const near = new Set([on])
  const reachable = new Map<number, boolean>()
  const found: (Way & { cost: number })[] = []
  for (const lean of leans) {
    // Once there are enough easy ones, harder postures are not worth a look.
    if (found.length >= 10 && effort(lean) > found[0].cost + 0.5) break
    for (const d of [0.34, 0.38, 0.42, 0.46, 0.5, 0.54, 0.58, 0.62]) {
      const spot = { x: box.x - Math.cos(a) * d, y: box.y - Math.sin(a) * d, a }
      if (!reachable.has(d)) reachable.set(d, canArrive(robot, spot, things))
      if (!reachable.get(d)) continue
      const stance = standAt(robot, spot, lean, { grip: hold.grip, box: at }, load, -0.05 - 0.15 * (lean.pelvis + lean.waist) - 0.2 * lean.drop)
      if (stance.off > 1e-6 || armRoom(robot, stance.arms) < SPARE) continue
      if (balance(robot, stance.body, load, true).room < BALANCE) continue
      if (firstHit(robot, stance.body, things, load, CLEARANCE, near, 0.001)) continue
      let open: Stance | null = null
      const opening = OPENINGS.find((o) => {
        open = standAt(robot, spot, lean, { grip: hold.grip, box: at, open: o }, null, stance.posture[0], true)
        return open.off < 1e-6 && armRoom(robot, open.arms) > SPARE && balance(robot, open.body, null).room > BALANCE && !firstHit(robot, open.body, things, load, CLEARANCE, near, 0.001)
      })
      if (!open || !opening) continue
      const chest = chestOf(humanoids[robot], { root: stance.body.root, waist: [0, 0, lean.waist] })
      if (!armsFollow(robot, hold.grip, 8, (v) => ({ chest, box: at, open: openAt(opening, v) }))) continue
      // Away from the joint limits is better, and so is room in front of the legs for the last step.
      const cost = effort(lean) + 2 * Math.max(0, 0.15 - armRoom(robot, stance.arms)) + 1.5 * (0.62 - d)
      found.push({ spot, stance, open, opening, lean, cost })
    }
  }
  found.sort((x, y) => x.cost - y.cost)
  // The first few differ in where they stand, because that is what decides about the way there.
  const spots = new Set<number>()
  const key = (w: Way) => Math.round(Math.hypot(w.spot.x - box.x, w.spot.y - box.y) * 100)
  const first = found.filter((w) => !spots.has(key(w)) && spots.add(key(w)))
  yield* first
  yield* found.filter((w) => !first.includes(w))
}

/** Can the arms follow the palms all the way, without a joint that hits its limit or jerks? Looks at the arms only, so it is quick. */
function armsFollow(robot: HumanoidId, grip: Grip, count: number, at: (v: number) => { chest: Pose; box: Pose; open?: Opening; near?: Pair<number[]> }): boolean {
  const model = humanoids[robot]
  const { arms } = limbsOf(robot)
  let before: number[][] | null = null
  for (let i = 0; i <= count; i++) {
    const { chest, box, open, near = holding(robot) } = at(i / count)
    const palms = palmsAt(grip, box, open)
    const now = arms.map((arm, side) => solveLimb(model, arm, chest, palms[side], near[side]))
    if (now.some((s) => s.off > 1e-6) || armRoom(robot, now.map((s) => s.q) as Pair<number[]>) < SPARE / 2) return false
    if (before && now.some((s, side) => s.q.some((v, j) => Math.abs(v - before![side][j]) > 0.45))) return false
    before = now.map((s) => s.q)
  }
  return true
}
/** The chest while the posture goes from one to another, seen from the spot where it stands. */
function chestBetween(robot: HumanoidId, a: Posture, b: Posture, share: number): Pose {
  const [ahead, drop, pelvis, waist] = a.map((v, i) => v + (b[i] - v) * share)
  return chestOf(humanoids[robot], { root: { pos: [ahead, 0, manners[robot].hip - drop], quat: quatFromAxisAngle([0, 1, 0], pelvis) }, waist: [0, 0, waist] })
}
const canMove = (robot: HumanoidId, hold: Hold, w: Way, ride: Ride) =>
  armsFollow(robot, hold.grip, 14, (v) => {
    const chest = chestBetween(robot, ride.stance.posture, w.stance.posture, ease(v / BENDS))
    return { chest, ...boxBetween(robot, chest, hold.grip, ride.angles, w.stance.arms, v) }
  })

export interface Trouble {
  why: 'reach' | 'box' | 'goal' | 'carry' | 'check'
  text: string
  time?: number
  hit?: Hit | null
}
export type CarryResult = { ok: true; plan: HumanoidPlan } | { ok: false; trouble: Trouble }

interface Ride {
  stance: Stance
  angles: Pair<number[]>
  cost: number
}
/**
 * Ways to carry the box in front of the body while it walks, at least `least` metres above the
 * floor. The box may lean towards the chest a little, as people carry a carton.
 */
function* ridesFor(robot: HumanoidId, box: Item, hold: Hold, least: number): Generator<Ride> {
  const depth = box.size[hold.across === 0 ? 1 : 0]
  const spot: Spot = { x: 0, y: 0, a: 0 }
  const { hip } = manners[robot]
  for (const tilt of [0, 0.12, 0.24, 0.36]) {
    for (const lean of [0.03, 0.12]) {
      for (const up of [0.02, 0.1, -0.06, 0.18, -0.14, -0.22, -0.3]) {
        for (const d of [0.13, 0.18, 0.24, 0.3]) {
          // A heavy box pulls the pelvis back, away from the leg in front. Then it walks lower.
          for (const drop of [0, 0.03, 0.06, 0.1]) {
            if (hip - drop + up < least) continue
            // The box looks the way it does when it is taken, and its front comes up.
            const quat = quatMul(quatFromAxisAngle([0, 1, 0], -tilt), quatFromAxisAngle([0, 0, 1], -hold.facing))
            const at: Pose = { pos: [depth / 2 + d, 0, hip - drop + up], quat }
            const load: Load = { size: box.size, weight: weightOf(box), at }
            const stance = standAt(robot, spot, { drop, pelvis: lean, waist: 0, head: 0.12 }, { grip: hold.grip, box: at }, load, -0.12)
            if (!canWalk(robot, stance.posture)) continue
            if (stance.off > 1e-6 || armRoom(robot, stance.arms) < SPARE || balance(robot, stance.body, load).room < BALANCE) break
            if (firstHit(robot, stance.body, [], load)) break
            // Level, close to the body, elbows down and with room at every joint.
            const cost = 1.2 * tilt + 0.8 * d + 0.5 * Math.abs(up) + 3 * Math.max(0, 0.15 - armRoom(robot, stance.arms)) + 4 * Math.max(0, flare(robot, stance.arms) - 0.08)
            yield { stance, angles: stance.arms, cost }
            break
          }
        }
      }
    }
  }
}
/** Do the legs reach the floor in every phase of a walk with the pelvis there? Tried out with a few steps. */
const walkable = new Map<string, boolean>()
function canWalk(robot: HumanoidId, posture: Posture): boolean {
  // To the next worse centimetre, so that few of them have to be tried.
  const tidy = posture.map((v, i) => (i === 0 ? Math.floor(v * 100) / 100 : i < 3 ? Math.round(v * 100) / 100 : 0)) as Posture
  const key = `${robot} ${tidy.slice(0, 3).join()}`
  if (!walkable.has(key)) {
    const { stride } = manners[robot]
    const s = new Script(robot, { x: 0, y: 0, a: 0 }, tidy)
    const arms = holding(robot)
    s.plan.arms = [{ kind: 'free', start: 0, seconds: 1, from: arms, to: arms }]
    s.walk([0, 1, 2, 3].map((i) => ({ x: i * stride.length, y: 0, a: 0 })), 0)
    const legs = humanoids[robot].groups.legs.map((l) => l[3])
    let ok = true
    for (let t = SHIFT; ok && t < SHIFT + 3 * stride.seconds; t += 0.04) {
      const { off, q } = poseAt(s.plan, t)
      ok = off < 1e-6 && legs.every((knee) => q[knee] > 0.25)
    }
    walkable.set(key, ok)
  }
  return walkable.get(key)!
}

/**
 * Hands up in front of the chest, wide enough for the box and clear of the table, while the
 * robot comes close or steps back.
 */
function tuckedArms(robot: HumanoidId, box: Item, hold: Hold): Pair<number[]> | null {
  const { hip } = manners[robot]
  const [wide] = holdsOf(box.size, [0.15], 0.5).filter((h) => h.across === hold.across && h.facing === hold.facing)
  for (const up of [0.08, 0.14, 0.03, 0.2]) {
    for (const ahead of [0.34, 0.38, 0.3, 0.42]) {
      const scale = hip / manners.apollo.hip
      const at: Pose = { pos: [ahead * scale, 0, hip + up * scale - box.size[2] / 2], quat: quatFromAxisAngle([0, 0, 1], -hold.facing) }
      const lean = { drop: 0, pelvis: WALKING[2], waist: WALKING[3], head: 0 }
      const s = standAt(robot, { x: 0, y: 0, a: 0 }, lean, { grip: wide.grip, box: at, open: [0.09, 0] }, null, -0.08)
      if (s.off < 1e-6 && armRoom(robot, s.arms) > SPARE && !firstHit(robot, s.body, [], null)) return s.arms
    }
  }
  return null
}

/** Puts movements in a row. */
class Script {
  readonly plan: HumanoidPlan
  spot: Spot
  posture: Posture
  constructor(robot: HumanoidId, start: Spot, posture: Posture) {
    const arms = hanging(manners[robot])
    this.spot = start
    this.posture = posture
    this.plan = {
      robot, seconds: 0, first: feetAt(start, manners[robot].stride.half), steps: [], posture, changes: [],
      arms: [{ kind: 'free', start: 0, seconds: 1, from: arms, to: arms }], grip: null, stages: [], box: null, worlds: [],
    }
  }
  stage(kind: Stage, start: number, seconds: number) {
    this.plan.stages.push({ kind, start, seconds, move: 0 })
    this.plan.seconds = Math.max(this.plan.seconds, start + seconds)
  }
  bend(to: Posture, start: number, seconds: number) {
    const by = to.map((v, i) => v - this.posture[i]) as Posture
    if (by.some((v) => Math.abs(v) > 1e-12)) this.plan.changes.push({ start, seconds, by })
    this.posture = to
  }
  arms(phase: ArmPhase) {
    this.plan.arms.push(phase)
  }
  /** Walks over some spots. Returns when both feet are down and the weight is between them. */
  walk(spots: Spot[], start: number): number {
    const { steps, end } = footsteps(spots, manners[this.plan.robot].stride, start)
    this.plan.steps.push(...steps)
    this.spot = spots.at(-1)!
    return end
  }
}

/** Straight back from a spot, without turning. */
function backOff(from: Spot, by: number, stride: number): Spot[] {
  const n = Math.max(1, Math.ceil(by / (stride * 0.75)))
  return Array.from({ length: n + 1 }, (_, i) => ({ x: from.x - (Math.cos(from.a) * by * i) / n, y: from.y - (Math.sin(from.a) * by * i) / n, a: from.a }))
}

function assemble(input: CarryInput, hold: Hold, pick: Way, drop: Way, ride: Ride, tuck: Pair<number[]>, pace: number): HumanoidPlan {
  const { robot, start, ways } = input
  const { stride } = manners[robot]
  const box = input.items.find((i) => i.id === input.box)!
  const s = new Script(robot, start, standing(robot))
  const { plan } = s
  plan.grip = hold.grip
  plan.box = box
  plan.worlds = [input.items, input.items.map((i) => (i.id === box.id ? input.goal : i))]
  const took = (seconds: number) => seconds * pace
  const hang = hanging(manners[robot])
  const near = (w: Way): Point2 => [w.spot.x - Math.cos(w.spot.a) * BACK, w.spot.y - Math.sin(w.spot.a) * BACK]

  /** Up to in front of a table, a turn there, and the last steps straight ahead. */
  const goTo = (corners: Point2[], w: Way, from: number) => {
    const way = bodySpots([[s.spot.x, s.spot.y], ...corners, near(w)], s.spot, w.spot.a, stride)
    const last = way.at(-1)!
    const n = Math.max(1, Math.ceil(BACK / (stride.length * 0.75)))
    for (let i = 1; i <= n; i++) way.push({ x: last.x + (Math.cos(w.spot.a) * BACK * i) / n, y: last.y + (Math.sin(w.spot.a) * BACK * i) / n, a: last.a })
    return s.walk(way, from)
  }

  // Empty-handed to the box. The hands come up during the last steps.
  s.bend(WALKING, 0.2, 0.8)
  let time = goTo(ways[0], pick, 0.4)
  const down = time - SHIFT
  s.stage('walk', 0, down)
  const at = poseOf(box)
  const up = Math.max(0, down - took(TAKES.ready) - 1.2)
  s.arms({ kind: 'free', start: up, seconds: took(TAKES.ready), from: hang, to: tuck })
  const reach = Math.max(took(TAKES.reach), 0.75 + SHIFT)
  s.arms({ kind: 'free', start: down, seconds: reach, from: tuck, to: pick.open.arms })
  s.bend(pick.stance.posture, down, reach)
  s.stage('reach', down, reach)
  time = down + reach
  s.arms({ kind: 'close', start: time, seconds: took(TAKES.close), box: at, open: pick.opening })
  s.arms({ kind: 'press', start: time + took(TAKES.close), seconds: TAKES.settle, box: at })
  s.stage('grip', time, took(TAKES.close) + TAKES.settle)
  time += took(TAKES.close) + TAKES.settle
  const carrying = ride.stance.posture
  s.arms({ kind: 'lift', start: time, seconds: took(TAKES.lift), rest: pick.stance.arms, ride: ride.angles })
  s.bend(carrying, time + took(TAKES.lift) * (1 - BENDS), took(TAKES.lift) * BENDS)
  s.stage('lift', time, took(TAKES.lift))
  time += took(TAKES.lift)

  // Back from the table, around, and on to the goal.
  s.arms({ kind: 'carry', start: time, seconds: 1, angles: ride.angles })
  const left = time
  const away = s.walk(backOff(s.spot, BACK, stride.length), time - SHIFT)
  time = goTo(ways[1], drop, away - 2 * SHIFT)
  const there = time - SHIFT
  s.stage('carry', left, there - left)
  const target = poseOf(input.goal)
  time = there + 0.15
  s.arms({ kind: 'lower', start: time, seconds: took(TAKES.lift) * 1.1, rest: drop.stance.arms, ride: ride.angles })
  s.bend(drop.stance.posture, time, took(TAKES.lift) * 1.1 * BENDS)
  s.stage('lower', there, 0.15 + took(TAKES.lift) * 1.1)
  time += took(TAKES.lift) * 1.1
  s.arms({ kind: 'press', start: time, seconds: TAKES.settle, box: target })
  s.arms({ kind: 'open', start: time + TAKES.settle, seconds: took(TAKES.close), box: target, open: drop.opening })
  s.stage('release', time, TAKES.settle + took(TAKES.close))
  time += TAKES.settle + took(TAKES.close)
  // Up again, and a step back to end with.
  s.arms({ kind: 'free', start: time, seconds: took(TAKES.rise), from: drop.open.arms, to: tuck })
  s.bend(WALKING, time, took(TAKES.rise))
  s.stage('rise', time, took(TAKES.rise))
  time += took(TAKES.rise)
  s.arms({ kind: 'free', start: time, seconds: took(TAKES.ready), from: tuck, to: hang })
  const end = s.walk(backOff(s.spot, BACK, stride.length), time - SHIFT)
  s.bend(standing(robot), end - SHIFT, 1)
  s.stage('stand', time, end + 0.8 - time)
  return plan
}

/** Seconds between two looks at a plan. Nothing moves more than 20 mm in this time but a swinging foot. */
export const LOOK = 0.01

export interface Fault {
  time: number
  what: 'reach' | 'hit' | 'balance' | 'speed'
  hit?: Hit
  joint?: number
  value?: number
}
/** Highest speed of any joint in radians per second, and highest change of it per second. Neither maker gives one, so this is our choice. */
export const JOINT_SPEED = 7
export const JOINT_JERK = 260

/** What it holds at a moment, and what that may touch. */
export function loadAt(plan: HumanoidPlan, moment: Moment, time: number): Load | null {
  const { box } = plan
  if (!box) return null
  const phase = plan.arms.findLast((p) => p.start <= time + 1e-12)!
  const weight = weightOf(box)
  if (moment.box) {
    // At the start and the end of a lift the box still touches what it stands on.
    const u = (time - phase.start) / phase.seconds
    const near = (phase.kind === 'lift' && u < 0.5) || (phase.kind === 'lower' && u > 0.5)
    return { size: box.size, weight, at: moment.box, ...(near && { on: phase.kind === 'lift' ? 'from' : 'to' }) }
  }
  return null
}

/** Goes through a plan in small steps and returns the first thing that is wrong. */
export function faultIn(plan: HumanoidPlan, input: Pick<CarryInput, 'items' | 'stand' | 'box' | 'goal' | 'onto' | 'robot'>, from: string, step = LOOK, [begin, end]: readonly [number, number] = [0, plan.seconds]): Fault | null {
  const { robot } = input
  const others = thingsOf(input.items.filter((i) => i.id !== input.box), input.stand)
  const [first, last] = plan.worlds.map((w) => w.filter((i) => i.id === input.box).map(boxThing))
  const lift = plan.stages.find((s) => s.kind === 'lift')!
  const release = plan.stages.find((s) => s.kind === 'release')!
  const close = plan.stages.find((s) => s.kind === 'reach')!
  const rise = plan.stages.find((s) => s.kind === 'rise')!
  let before: number[] | null = null
  let pace: number[] | null = null
  const count = Math.ceil((end - begin) / step)
  for (let i = 0; i <= count; i++) {
    const time = Math.min(end, begin + i * step)
    const m = poseAt(plan, time)
    if (m.off > 1e-5) return { time, what: 'reach', value: m.off }
    if (before) {
      const joint = m.q.findIndex((v, j) => Math.abs(v - before![j]) > JOINT_SPEED * step)
      if (joint >= 0) return { time, what: 'speed', joint, value: Math.abs(m.q[joint] - before[joint]) / step }
      const now = m.q.map((v, j) => (v - before![j]) / step)
      const jolt = pace && step <= LOOK ? now.findIndex((v, j) => Math.abs(v - pace![j]) > JOINT_JERK * step) : -1
      if (jolt >= 0 && time < end) return { time, what: 'speed', joint: jolt, value: Math.abs(now[jolt] - pace![jolt]) / step }
      pace = now
    }
    before = m.q
    const held = loadAt(plan, m, time)
    const load = held && { ...held, ...(held.on && { on: held.on === 'from' ? from : input.onto }) }
    // The box as something that stands there, before it is taken and after it is put down.
    const still = time < lift.start ? first : time >= release.start ? last : []
    const near = new Set<string>()
    const atBox = (time > close.start && time < lift.start + lift.seconds) || (time > release.start - 2 && time < rise.start + rise.seconds)
    if (atBox) for (const id of [from, input.onto, input.box]) near.add(id)
    const touching = time > close.start + close.seconds * 0.5 && time < rise.start + rise.seconds * 0.5
    const things = touching ? others : [...others, ...still]
    const hit = firstHit(robot, m, things, load, CLEARANCE, near, 0.001) ?? (touching && still.length ? firstHit(robot, m, still, null, 0) : null)
    if (hit) return { time, what: 'hit', hit }
    if (m.stands[0] && m.stands[1] && !walking(plan, time)) {
      const gripping = time >= lift.start - TAKES.settle && time < release.start + TAKES.settle
      const weight = load ?? (gripping ? { size: plan.box!.size, weight: weightOf(plan.box!), at: poseOf(time < lift.start + 1 ? plan.box! : input.goal) } : null)
      // While the box still rests on something, its weight can be on either.
      const rest = time < lift.start + lift.seconds ? plan.box!.z : input.goal.z
      const { room } = balance(robot, m, weight, !m.box || Math.abs(m.box.pos[2] - rest) < 0.004)
      if (room < BALANCE) return { time, what: 'balance', value: room }
    }
  }
  return null
}
/** Between the first step of a walk and the last one, balance is not looked at. */
export const walking = (plan: HumanoidPlan, time: number): boolean => {
  const next = plan.steps.find((s) => s.start + s.seconds > time)
  const last = plan.steps.findLast((s) => s.start + s.seconds <= time)
  return Boolean(next && (next.start <= time || (last && next.start - (last.start + last.seconds) < 2 * SHIFT)))
}

export function planCarry(input: CarryInput, tell?: (text: string) => void): CarryResult {
  const { robot, items } = input
  const box = items.find((i) => i.id === input.box)!
  const from = items.find((i) => i.id !== box.id && box.z > 0 && Math.abs(i.z + i.size[2] - box.z) < 0.01 && Math.hypot(i.x - box.x, i.y - box.y) < Math.hypot(i.size[0], i.size[1]) / 2)?.id ?? ''
  const others = thingsOf(items.filter((i) => i.id !== box.id), input.stand)
  let trouble: Trouble = { why: 'reach', text: 'No way to stand and reach both places was found.' }
  // Near the floor the fingers point down and take the box higher up.
  const low = Math.min(box.z, input.goal.z) < 0.4
  for (const high of low ? [0.76, 0.66, 0.55] : [0.5, 0.68]) {
    for (const down of low ? [0.75, 0.9, 0.6, 1.05] : [0.4, 0.6, 0.2, 0.8, 0]) {
      for (const hold of holdsOf(box.size, [down], high)) {
        const a = toRad(box.turn) + hold.facing
        const b = toRad(input.goal.turn) + hold.facing
        if (!roomToStand(box, a, others) || !roomToStand(input.goal, b, others)) continue
        const tuck = tuckedArms(robot, box, hold)
        const rides = [...ridesFor(robot, box, hold, Math.max(box.z, input.goal.z) + 0.03)].sort((x, y) => x.cost - y.cost).slice(0, 60)
        if (!rides.length || !tuck) {
          tell?.(`high ${high} down ${down} across ${hold.across}: ${rides.length ? 'no tuck' : 'no ride'}`)
          continue
        }
        const picks = [...take(waysToStand(robot, box, hold, a, others, from), 14)]
        if (!picks.length) continue
        const drops = [...take(waysToStand(robot, input.goal, hold, b, others, input.onto), 14)]
        tell?.(`high ${high} down ${down} across ${hold.across} facing ${hold.facing.toFixed(2)}: ${picks.length} ways to pick, ${drops.length} to put down, ${rides.length} rides`)
        if (!drops.length) continue
        const failed = (plan: HumanoidPlan, fault: Fault, way: Way) => {
          tell?.(JSON.stringify({ ...fault, stage: plan.stages.findLast((s) => s.start <= fault.time)?.kind, way: [way.lean, way.spot] }))
          trouble = { why: 'check', text: 'A way was found, but something is in it.', time: fault.time, hit: fault.hit }
        }
        const time = (plan: HumanoidPlan, kind: Stage) => plan.stages.find((s) => s.kind === kind)!
        for (const ride of rides) {
          // Only ways that the arms can follow are worth a closer look.
          const lifts = picks.filter((w) => canMove(robot, hold, w, ride))
          const lowers = lifts.length ? drops.filter((w) => canMove(robot, hold, w, ride)) : []
          if (!lowers.length) continue
          for (const pick of lifts) {
            // Taking the box is looked at first, then the way there. Neither depends on how it is put down.
            let plan = assemble(input, hold, pick, lowers[0], ride, tuck, 1)
            const taken = time(plan, 'carry').start
            const early = faultIn(plan, input, from, 0.03, [time(plan, 'reach').start, taken]) ?? faultIn(plan, input, from, 0.03, [0, taken])
            if (early) {
              failed(plan, early, pick)
              continue
            }
            for (const put of lowers) {
              plan = assemble(input, hold, pick, put, ride, tuck, 1)
              const fault = faultIn(plan, input, from, 0.03, [time(plan, 'lower').start, plan.seconds]) ?? faultIn(plan, input, from, 0.03, [taken, plan.seconds]) ?? faultIn(plan, input, from)
              if (!fault) return { ok: true, plan }
              failed(plan, fault, put)
              if (fault.time < time(plan, 'lower').start) break // the way there does not work with this ride
            }
            break
          }
        }
      }
    }
  }
  return { ok: false, trouble }
}
function* take<T>(from: Generator<T>, count: number): Generator<T> {
  let n = 0
  for (const v of from) {
    yield v
    if (++n >= count) return
  }
}
/** Is the floor free where it would have to stand? A quick look before anything is worked out. */
function roomToStand(box: Item, a: number, things: readonly Thing[]): boolean {
  const [x, y] = [box.x - Math.cos(a) * 0.5, box.y - Math.sin(a) * 0.5]
  return !things.some((t) => t.solids.some((s) => s.low && s.high && s.low[2] < 1.2 && x > s.low[0] && x < s.high[0] && y > s.low[1] && y < s.high[1]))
}
