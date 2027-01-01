/**
 * Plans one job for a humanoid: walk to a box, lift it with both hands, carry it and put it down.
 *
 * It looks for a side of the box and of its destination with room to stand, a free way over the
 * floor and a way to hold the box at both ends. Then it puts the movements in a row and goes
 * through the very plan that will play in small steps. Whatever is wrong there means that the
 * next way is tried. A plan that touches something, tips over or breaks a limit is never
 * returned. When there is none, it says what stands against it.
 */
import type { Place } from '../cell/check.ts'
import type { Item } from '../cell/items.ts'
import { itemName, toItem, weightOf, wrapTurn } from '../cell/items.ts'
import { ROBOT, itemsOverlap } from '../cell/check.ts'
import { kg } from '../cell/load.ts'
import { supportOf, ridersOf } from '../cell/place.ts'
import { HANDS, LOWEST, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import type { Pose } from '../kinematics/fk.ts'
import { distance, quatFromAxisAngle, quatMul, toRad } from '../kinematics/math.ts'
import type { Pair } from '../kinematics/model.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyPoses, within } from './body.ts'
import type { Point2 } from './body.ts'
import { ARM, BALANCE, CLEARANCE, balance, boxSolid, boxThing, firstHit, handLinks, postsOf, thingsOf } from './check.ts'
import type { Hit, Load, StillArm, Thing } from './check.ts'
import { SHIFT, bodySpots, ease, feetAt, footsteps, wrapAngle } from './gait.ts'
import type { Spot, Stride } from './gait.ts'
import { solveLimb } from './limb.ts'
import { Lookout } from './lookout.ts'
import { BENDS, blend, boxBetween, boxInHands, chestOf, flare, hanging, holding, limbsOf, manners, openAt, palmsAt, poseAt, solesAt, standing, strideFor, trunkAt } from './plan.ts'
import type { ArmPhase, Grip, HumanoidPlan, Opening, Moment, Posture, Stage } from './plan.ts'
import { holdsOf, standAt } from './stance.ts'
import type { Hold, Stance } from './stance.ts'
import { bodySolids } from './touch.ts'
import { findWay, groundOf, roomAt, widestWay } from './way.ts'
import type { Girth, Ground } from './way.ts'
import { hitPhrase } from './words.ts'
import { ARMS, allowance, forFree, looked, looks, tidy } from './work.ts'

export interface CarryInput {
  robot: HumanoidId
  /** Walking speed in metres per second. */
  speed: number
  start: Spot
  /** Everything in the cell but the humanoid itself. */
  items: Item[]
  /** The stand of the arm, when there is one. */
  stand: Place | null
  /** The arm on it, when it stands still all the time, as in production. */
  arm?: StillArm
  /** Where it walks when the box is down, to wait for the next one. Without it, it only steps back. */
  back?: Spot
  /** Which way it looks when it takes the box, in radians, when that is given. */
  facing?: number
  box: string
  /** The box at its destination, and what it comes to stand on. */
  goal: Item
  onto: string
}

/** Metres that it steps back from a table before it turns away from it, at least, and at most with a big box. */
const BACK = 0.45
const BACKS = [BACK, 0.6, 0.75, 0.9, 1.05]
/** Metres that the palms are aside of the box and above their place on it, before they come down and close. The widest that works is taken. */
const OPENINGS: Opening[] = [[0.08, 0.1], [0.07, 0.05], [0.06, 0.02], [0.045, 0]]
/** Seconds: to bring the hands up on the way, to reach, to close the palms, for the grip to build up, to lift, to stand up again, to bring the box from above a table to the chest or back. */
const TAKES = { ready: 1.1, reach: 1.5, close: 1.1, settle: 0.3, lift: 2, rise: 1.5, bring: 1.3 }
/** Leaning ahead a little while it walks. */
const WALKING: Posture = [0, 0, 0.03, 0.03, 0, 1]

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
      (waist < 0.25 ? [0] : waist < 0.8 ? [0, 0.2, 0.35] : [0, 0.2, 0.35, 0.5, 0.65]).map((pelvis) => ({ drop, pelvis, waist, head: Math.max(0, 0.45 - (waist + pelvis) * 0.35) })),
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
  /** Metres from the middle of the box. */
  away: number
}
/** Distances to stand from the middle of a box, in metres. */
const AWAY = [0.34, 0.38, 0.42, 0.46, 0.5, 0.54, 0.58, 0.62]

/** Radians that every arm joint keeps from its limits while it holds something. At a limit the elbow would jerk out. */
const SPARE = 0.03
const armRoom = (robot: HumanoidId, arms: Pair<number[]>): number => {
  const { joints, groups } = humanoids[robot]
  return Math.min(...arms.flatMap((q, side) => q.map((v, i) => Math.min(v - joints[groups.arms[side][i]].min, joints[groups.arms[side][i]].max - v))))
}

/** Can it walk up to a spot without its legs or body touching something? The arms are looked at later. */
function canArrive(robot: HumanoidId, spot: Spot, things: readonly Thing[]): boolean {
  const stride = manners[robot].stride
  const s = new Script(robot, { ...spot, x: spot.x - Math.cos(spot.a) * BACK, y: spot.y - Math.sin(spot.a) * BACK }, WALKING, stride)
  const arms = holding(robot)
  s.plan.arms = [{ kind: 'free', start: 0, seconds: 1, from: arms, to: arms }]
  const end = s.walk(backOff(spot, BACK, stride.length).reverse(), 0)
  for (let t = SHIFT; t < end; t += 0.06) {
    looked()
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
export function* waysToStand(robot: HumanoidId, box: Item, hold: Hold, a: number, things: readonly Thing[], on: string, only?: Pick<Way, 'lean' | 'away'>, enough = 10): Generator<Way> {
  const at = poseOf(box)
  const load: Load = { size: box.size, weight: weightOf(box), at, on }
  const near = new Set([on]) // nothing, when it stands on the floor
  const reachable = new Map<number, boolean>()
  const found: (Way & { cost: number })[] = []
  for (const lean of only ? [only.lean] : leans) {
    // Once there are enough easy ones, harder postures are not worth a look.
    if (found.length >= enough && (enough === 1 || effort(lean) > found[0].cost + 0.15)) break
    for (const d of only ? [only.away] : AWAY) {
      const spot = { x: box.x - Math.cos(a) * d, y: box.y - Math.sin(a) * d, a }
      if (!reachable.has(d)) reachable.set(d, canArrive(robot, spot, things))
      if (!reachable.get(d)) continue
      looked()
      const stance = standAt(robot, spot, lean, { grip: hold.grip, box: at }, load, -0.05 - 0.15 * (lean.pelvis + lean.waist) - 0.2 * lean.drop)
      if (stance.off > 1e-6 || armRoom(robot, stance.arms) < SPARE) continue
      if (balance(robot, stance.body, load, true).room < BALANCE) continue
      if (firstHit(robot, stance.body, things, load, CLEARANCE, near, 0.001)) continue
      let open: Stance | null = null
      const opening = OPENINGS.find((o) => {
        looked()
        open = standAt(robot, spot, lean, { grip: hold.grip, box: at, open: o }, null, stance.posture[0], true)
        return open.off < 1e-6 && armRoom(robot, open.arms) > SPARE && balance(robot, open.body, null).room > BALANCE && !firstHit(robot, open.body, things, load, CLEARANCE, near, 0.001)
      })
      if (!open || !opening) continue
      const chest = chestOf(humanoids[robot], { root: stance.body.root, waist: [0, 0, lean.waist] })
      if (!armsFollow(robot, hold.grip, 8, (v) => ({ chest, box: at, open: openAt(opening, v) }))) continue
      // Away from the joint limits is better, and so is room in front of the legs for the last step.
      const cost = tidy(effort(lean) + 2 * Math.max(0, 0.15 - armRoom(robot, stance.arms)) + 1.5 * (0.62 - d))
      found.push({ spot, stance, open, opening, lean, away: d, cost })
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

/** Is there any way to stand there with both palms on the box? */
const canStand = (robot: HumanoidId, box: Item, hold: Hold, a: number, things: readonly Thing[], on: string) => !waysToStand(robot, box, hold, a, things, on, undefined, 1).next().done

/** Can the arms follow the palms all the way, without a joint that hits its limit or jerks? Looks at the arms only, so it is quick. */
function armsFollow(robot: HumanoidId, grip: Grip, count: number, at: (v: number) => { chest: Pose; box: Pose; open?: Opening; near?: Pair<number[]> }): boolean {
  const model = humanoids[robot]
  const { arms } = limbsOf(robot)
  let before: number[][] | null = null
  for (let i = 0; i <= count; i++) {
    looked(ARMS)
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
/** How early the arms are stretched out, against the body. */
const LEADS = [1, 0.6]
const canMove = (robot: HumanoidId, hold: Hold, w: Way, ride: Ride, lead: number) =>
  armsFollow(robot, hold.grip, 14, (v) => {
    const chest = chestBetween(robot, ride.stance.posture, w.stance.posture, ease(v / BENDS))
    return { chest, ...boxBetween(robot, chest, hold.grip, ride.angles, w.stance.arms, v, lead) }
  })
/** Can the box go from one way of carrying it to the other, with both palms where they are? */
const canBring = (robot: HumanoidId, hold: Hold, from: Ride, to: Ride) =>
  armsFollow(robot, hold.grip, 14, (v) => {
    const chest = chestBetween(robot, from.stance.posture, to.stance.posture, ease(v))
    const near = blend(from.angles, to.angles, ease(v))
    return { chest, box: within(chest, boxInHands(robot, hold.grip, near)), near }
  })
/** One way to stand, and how the arms lead there. */
interface Move extends Way {
  lead: number
}
const movesFor = (robot: HumanoidId, hold: Hold, list: Way[], ride: Ride): Move[] =>
  list.flatMap((w) => LEADS.filter((lead) => canMove(robot, hold, w, ride, lead)).map((lead) => ({ ...w, lead }))).sort((a, b) => b.lead - a.lead)

/** Why a job cannot be done. */
export type CarryCause = 'heavy' | 'size' | 'covered' | 'taken' | 'room' | 'way' | 'height' | 'edge' | 'tight'
export interface Refusal {
  ok: false
  cause: CarryCause
  /** Which end it is about. */
  end?: 'part' | 'spot'
  why: string
  blocker: string | null
}
export type CarryResult = { ok: true; plan: HumanoidPlan; hint: Hint } | Refusal
/** What worked for a box, to be tried first for the next one like it. */
export interface Hint {
  hold: Hold
  pick: Pick<Way, 'lean' | 'away'>
  drop: Pick<Way, 'lean' | 'away'>
  rides: Rides
}

export interface Ride {
  stance: Stance
  hold: Hold
  angles: Pair<number[]>
  /** Height of the underside of the box, in metres. */
  height: number
  /** Height of its lowest edge, which is less when it leans towards the chest. */
  low: number
  /** 1 when the upper arms hang straight down, 0 when they are level. */
  hang: number
  cost: number
}
/** Metres that the box is above the pelvis while it is carried, and how far above a table it has to be to get over it. */
const UPS = [0.02, 0.1, -0.06, 0.18, -0.14, -0.22, -0.3]
const OVER = 0.03
const clears = (ride: Ride, table: number) => ride.height >= table + OVER && ride.low >= table + CLEARANCE
/** How the arms of a person with a carton hang: elbows down, not lifted to get around the box. */
const RELAXED = 0.8
function hangOf(robot: HumanoidId, { body }: Stance): number {
  const { links, groups } = humanoids[robot]
  const poses = bodyPoses(humanoids[robot], body)
  const at = (joint: number) => poses[links.findIndex((l) => l.joint === joint)].pos
  return Math.min(...groups.arms.map((arm) => (at(arm[0])[2] - at(arm[3])[2]) / distance(at(arm[0]), at(arm[3]))))
}
const strolls = new WeakMap<Ride, boolean>()
/** Do its thighs stay clear of the box while it walks with it? Tried out with a few steps. */
function canStroll(robot: HumanoidId, box: Item, ride: Ride, stride: Stride): boolean {
  let ok = strolls.get(ride)
  if (ok === undefined) {
    const s = new Script(robot, { x: 0, y: 0, a: 0 }, ride.stance.posture, stride)
    s.plan.grip = ride.hold.grip
    s.plan.arms = [{ kind: 'carry', start: 0, seconds: 1, angles: ride.angles }]
    s.walk([0, 1, 2, 3].map((i) => ({ x: i * stride.length, y: 0, a: 0 })), 0)
    ok = true
    for (let t = SHIFT; ok && t < SHIFT + 3 * stride.seconds; t += 0.04) {
      const m = poseAt(s.plan, t)
      ok = m.off < 1e-6 && !firstHit(robot, m, [], { size: box.size, weight: weightOf(box), at: m.box! })
    }
    strolls.set(ride, ok)
  }
  return ok
}
const rides = new Map<string, Ride[]>()
/** Ways to carry a box of this size and weight, the best ones first. The same for every box like it, so they are kept. */
function ridesFor(robot: HumanoidId, box: Item, hold: Hold, stride: Stride): Ride[] {
  // Taken from behind it is carried like from the front, so both are worked out from the front.
  const high = hold.grip.palms[0].pos[2] / box.size[2]
  const key = JSON.stringify([robot, box.size, weightOf(box), hold.across, hold.down, high, stride.length])
  let found = rides.get(key)
  if (!found) {
    if (rides.size > 60) rides.clear()
    const front = holdsOf(box.size, [hold.down], high).find((h) => h.across === hold.across)!
    rides.set(key, (found = [...allRides(robot, box, front, stride)].sort((x, y) => x.cost - y.cost)))
  }
  return found
}
/** The box in front of the body while it walks. It may lean towards the chest a little, as people carry a carton. */
function* allRides(robot: HumanoidId, box: Item, hold: Hold, stride: Stride): Generator<Ride> {
  const depth = box.size[hold.across === 0 ? 1 : 0]
  const spot: Spot = { x: 0, y: 0, a: 0 }
  const { hip } = manners[robot]
  for (const tilt of [0, 0.12, 0.24, 0.36]) {
    for (const lean of [0.03, 0.12]) {
      for (const up of UPS) {
        for (const d of [0.13, 0.18, 0.24, 0.3]) {
          // A heavy box pulls the pelvis back, away from the leg in front. Then it walks lower.
          for (const drop of [0, 0.03, 0.06, 0.1]) {
            if (hip - drop + up < 0.2) continue
            // The box looks the way it does when it is taken, and its front comes up.
            const quat = quatMul(quatFromAxisAngle([0, 1, 0], -tilt), quatFromAxisAngle([0, 0, 1], -hold.facing))
            const at: Pose = { pos: [depth / 2 + d, 0, hip - drop + up], quat }
            const load: Load = { size: box.size, weight: weightOf(box), at }
            const stance = standAt(robot, spot, { drop, pelvis: lean, waist: 0, head: 0.12 }, { grip: hold.grip, box: at }, load, -0.12)
            if (!canWalk(robot, stance.posture, stride)) continue
            if (stance.off > 1e-6 || armRoom(robot, stance.arms) < SPARE || balance(robot, stance.body, load).room < BALANCE) break
            if (firstHit(robot, stance.body, [], load)) break
            // Level, close to the body, elbows down and with room at every joint.
            const cost = tidy(1.2 * tilt + 0.8 * d + 0.5 * Math.abs(up) + 3 * Math.max(0, 0.15 - armRoom(robot, stance.arms)) + 4 * Math.max(0, flare(robot, stance.arms) - 0.08))
            yield { stance, hold, angles: stance.arms, height: hip - drop + up, low: hip - drop + up - (depth / 2) * Math.sin(tilt), hang: hangOf(robot, stance), cost }
            break
          }
        }
      }
    }
  }
}
/** Do the legs reach the floor in every phase of a walk with the pelvis there? Tried out with a few steps. */
const walkable = new Map<string, boolean>()
function canWalk(robot: HumanoidId, posture: Posture, stride: Stride): boolean {
  // To the next worse centimetre, so that few of them have to be tried.
  const rough = posture.map((v, i) => (i === 0 ? Math.floor(v * 100 + 1e-6) / 100 : i < 3 ? Math.round(v * 100) / 100 : 0)) as Posture
  const key = `${robot} ${stride.length} ${rough.slice(0, 3).join()}`
  if (!walkable.has(key)) {
    const s = new Script(robot, { x: 0, y: 0, a: 0 }, rough, stride)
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
 * Hands up in front of the chest, wide enough for the box and above the table it comes to or
 * steps back from. `top` is how high that is. The best one first.
 */
function* tuckedArms(robot: HumanoidId, box: Item, hold: Hold, top: number): Generator<Pair<number[]>> {
  const { hip } = manners[robot]
  const scale = hip / manners.apollo.hip
  const [wide] = holdsOf(box.size, [0.15], 0.5).filter((h) => h.across === hold.across && h.facing === hold.facing)
  const high = Math.max(hip + 0.08 * scale, top + 0.1)
  const over = top + box.size[2] + 0.1
  for (const aside of [0.14, 0.1, 0.2, 0.05]) {
    for (const palms of [high, high + 0.06, high - 0.05, high + 0.12, over]) {
      for (const ahead of [0.34, 0.38, 0.3, 0.42, 0.26]) {
        const at: Pose = { pos: [ahead * scale, 0, palms - box.size[2] / 2], quat: quatFromAxisAngle([0, 0, 1], -hold.facing) }
        const lean = { drop: 0, pelvis: WALKING[2], waist: WALKING[3], head: 0 }
        looked()
        const s = standAt(robot, { x: 0, y: 0, a: 0 }, lean, { grip: wide.grip, box: at, open: [aside, 0] }, null, -0.08)
        if (s.off > 1e-6 || armRoom(robot, s.arms) < SPARE || firstHit(robot, s.body, [], null)) continue
        yield s.arms
        break // the next one should be really different
      }
    }
  }
}

/** Puts movements in a row. */
class Script {
  readonly plan: HumanoidPlan
  spot: Spot
  posture: Posture
  constructor(robot: HumanoidId, start: Spot, posture: Posture, stride: Stride) {
    const arms = hanging(manners[robot])
    this.spot = start
    this.posture = posture
    this.plan = {
      robot, seconds: 0, stride, first: feetAt(start, stride.half), steps: [], posture, changes: [],
      arms: [{ kind: 'free', start: 0, seconds: 1, from: arms, to: arms }], grip: null, stages: [], box: null, goal: null,
    }
  }
  stage(kind: Stage, start: number, seconds: number) {
    this.plan.stages.push({ kind, start, seconds })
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
    const { steps, end } = footsteps(spots, this.plan.stride, start)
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

/**
 * How the box is carried: over the edge where it is taken, on the way, and over the edge where it
 * goes. Mostly all three are the same. A small robot at a high table lifts the box higher than it
 * would carry it, so it brings it down to its chest as soon as it is clear of the table.
 */
interface Rides {
  pick: Ride
  way: Ride
  drop: Ride
}
/** One way to do the whole job: which hold, where to stand, how to carry it, and the ways in between. */
interface Choice {
  hold: Hold
  pick: Move
  drop: Move
  rides: Rides
  tuck: Pair<Pair<number[]>>
  /** Corners on the way to the box, on the way to its destination and on the way back, and how far it steps back before and after. */
  ways: [Point2[], Point2[], Point2[]]
  backs: [toBox: number, fromBox: number, toGoal: number, fromGoal: number]
}
const behind = ({ x, y, a }: Spot, by: number): Point2 => [x - Math.cos(a) * by, y - Math.sin(a) * by]

function assemble(input: CarryInput, stride: Stride, { hold, pick, drop, rides, tuck, ways, backs }: Choice): HumanoidPlan | null {
  const { robot, start } = input
  const box = input.items.find((i) => i.id === input.box)!
  const s = new Script(robot, start, standing(robot), stride)
  const { plan } = s
  plan.grip = hold.grip
  plan.box = box
  plan.goal = input.goal
  const hang = hanging(manners[robot])

  /** Up to in front of a table, a turn there, and the last steps straight ahead. */
  const goTo = (corners: Point2[], w: Way, back: number, from: number) => {
    const way = bodySpots([[s.spot.x, s.spot.y], ...corners, behind(w.spot, back)], s.spot, w.spot.a, stride)
    const last = way.at(-1)!
    const n = Math.max(1, Math.ceil(back / (stride.length * 0.75)))
    for (let i = 1; i <= n; i++) way.push({ x: last.x + (Math.cos(w.spot.a) * back * i) / n, y: last.y + (Math.sin(w.spot.a) * back * i) / n, a: last.a })
    return s.walk(way, from)
  }

  // Empty-handed to the box. The hands come up during the last steps.
  s.bend(WALKING, 0.2, 0.8)
  let time = goTo(ways[0], pick, backs[0], 0.4)
  const down = time - SHIFT
  s.stage('walk', 0, down)
  const at = poseOf(box)
  const up = Math.max(0, down - TAKES.ready - 1.2)
  s.arms({ kind: 'free', start: up, seconds: TAKES.ready, from: hang, to: tuck[0] })
  const reach = Math.max(TAKES.reach, 0.75 + SHIFT)
  s.arms({ kind: 'free', start: down, seconds: reach, from: tuck[0], to: pick.open.arms })
  s.bend(pick.stance.posture, down, reach)
  s.stage('reach', down, reach)
  time = down + reach
  s.arms({ kind: 'close', start: time, seconds: TAKES.close, box: at, open: pick.opening })
  s.arms({ kind: 'press', start: time + TAKES.close, seconds: TAKES.settle, box: at })
  s.stage('grip', time, TAKES.close + TAKES.settle)
  time += TAKES.close + TAKES.settle
  s.arms({ kind: 'lift', start: time, seconds: TAKES.lift, rest: pick.stance.arms, ride: rides.pick.angles, ...(pick.lead < 1 && { lead: pick.lead }) })
  s.bend(rides.pick.stance.posture, time + TAKES.lift * (1 - BENDS), TAKES.lift * BENDS)
  s.stage('lift', time, TAKES.lift)
  time += TAKES.lift

  // Back from the table, around, and on to the goal.
  s.arms({ kind: 'carry', start: time, seconds: 1, angles: rides.pick.angles })
  const left = time
  const away = s.walk(backOff(s.spot, backs[1], stride.length), time - SHIFT)
  time = goTo(ways[1], drop, backs[2], away - 2 * SHIFT)
  const there = time - SHIFT
  s.stage('carry', left, there - left)
  if (rides.pick !== rides.way || rides.drop !== rides.way) {
    // Lower than the table only where the box is not above it: the first moment after it was taken, and the last one before it is put down.
    const ground = groundOf(input.items.filter((i) => i.id !== box.id), input.stand, postsOf(input.stand, input.arm))
    const now = { ...plan, steps: plan.steps.slice() }
    const clear = (time: number, ride: Ride) => {
      const chest = chestOf(humanoids[robot], trunkAt({ ...now, posture: ride.stance.posture, changes: [] }, time))
      const { points } = boxSolid(box.size, within(chest, boxInHands(robot, hold.grip, ride.angles)))
      return points.every((p, i) => points.slice(i).every((q) => roomAt(ground, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2) > 0.03))
    }
    const bring = (from: Ride, to: Ride, start: number) => {
      s.arms({ kind: 'bring', start, seconds: TAKES.bring, from: from.angles, to: to.angles })
      s.arms({ kind: 'carry', start: start + TAKES.bring, seconds: 1, angles: to.angles })
      s.bend(to.stance.posture, start, TAKES.bring)
    }
    let [low, high] = [left, there]
    if (rides.pick !== rides.way) {
      while (low < there && !clear(low, rides.pick)) low += 0.05
      bring(rides.pick, rides.way, low)
      low += TAKES.bring
    }
    if (rides.drop !== rides.way) {
      while (high > left && !clear(high, rides.drop)) high -= 0.05
      high -= TAKES.bring
      bring(rides.way, rides.drop, high)
    }
    if (low > high) return null
  }
  const target = poseOf(input.goal)
  time = there + 0.15
  const lower = TAKES.lift * 1.1
  s.arms({ kind: 'lower', start: time, seconds: lower, rest: drop.stance.arms, ride: rides.drop.angles, ...(drop.lead < 1 && { lead: drop.lead }) })
  s.bend(drop.stance.posture, time, lower * BENDS)
  s.stage('lower', there, 0.15 + lower)
  time += lower
  s.arms({ kind: 'press', start: time, seconds: TAKES.settle, box: target })
  s.arms({ kind: 'open', start: time + TAKES.settle, seconds: TAKES.close, box: target, open: drop.opening })
  s.stage('release', time, TAKES.settle + TAKES.close)
  time += TAKES.settle + TAKES.close
  // Up again, and a step back to end with.
  s.arms({ kind: 'free', start: time, seconds: TAKES.rise, from: drop.open.arms, to: tuck[1] })
  s.bend(WALKING, time, TAKES.rise)
  s.stage('rise', time, TAKES.rise)
  time += TAKES.rise
  const end = s.walk(backOff(s.spot, backs[3], stride.length), time - SHIFT)
  // The hands come down once they are clear of the table.
  s.arms({ kind: 'free', start: Math.max(time, end - SHIFT - TAKES.ready * 0.75), seconds: TAKES.ready, from: tuck[1], to: hang })
  if (!input.back) {
    s.bend(standing(robot), end - SHIFT, 1)
    s.stage('stand', time, end + 0.8 - time)
    return plan
  }
  // And on to where it waits, without standing still in between.
  const { x, y, a } = input.back
  s.stage('stand', time, end - 2 * SHIFT - time)
  const last = s.walk(bodySpots([[s.spot.x, s.spot.y], ...ways[2], [x, y]], s.spot, a, stride), end - 2 * SHIFT)
  s.bend(standing(robot), last - SHIFT, 1)
  s.stage('back', end - 2 * SHIFT, last + 0.8 - (end - 2 * SHIFT))
  return plan
}

/** Metres straight ahead from where it waits to where it takes a box, or null when it would have to turn first. */
function aheadOf(from: Spot, to: Spot): number | null {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const along = dx * Math.cos(to.a) + dy * Math.sin(to.a)
  const aside = dy * Math.cos(to.a) - dx * Math.sin(to.a)
  return Math.abs(wrapAngle(to.a - from.a)) < 1e-7 && Math.abs(aside) < 1e-7 && along > 0.15 && along < 1.5 ? along : null
}

/** A walk without a box, to get out of the way. Null when there is no free way. */
export function planWalk({ robot, speed, start, items, stand, arm }: Pick<CarryInput, 'robot' | 'speed' | 'start' | 'items' | 'stand' | 'arm'>, to: Spot): HumanoidPlan | null {
  const stride = strideFor(robot, speed)
  const corners = findWay(groundOf(items, stand, postsOf(stand, arm)), [start.x, start.y], [to.x, to.y], manners[robot].girth)
  if (!corners) return null
  const s = new Script(robot, start, standing(robot), stride)
  s.bend(WALKING, 0.2, 0.8)
  const end = s.walk(bodySpots([[start.x, start.y], ...corners, [to.x, to.y]], start, to.a, stride), 0.4)
  s.bend(standing(robot), end - SHIFT, 1)
  s.stage('walk', 0, end + 0.8)
  const all = new Lookout(robot, thingsOf(items, stand, arm))
  const count = Math.ceil(s.plan.seconds / LOOK)
  for (let i = 0; i <= count; i++) if (all.look(poseAt(s.plan, Math.min(i * LOOK, s.plan.seconds)), null, NOTHING, 0, 0.03)) return null
  return s.plan
}
const NOTHING: ReadonlySet<string> = new Set()
/** How far to step back from a spot in front of something, so that there is room to turn. As little as is enough. */
export const gateAt = (ground: Ground, spot: Spot, round: number): number =>
  BACKS.find((b) => roomAt(ground, ...behind(spot, b)) >= round) ?? BACKS.reduce((best, b) => (roomAt(ground, ...behind(spot, b)) > roomAt(ground, ...behind(spot, best)) ? b : best))
/** Where it waits for a box that it takes looking along `a`: some way behind the place where it will stand, with room to turn. */
export function waitFor(robot: HumanoidId, box: Pick<Item, 'x' | 'y'>, a: number, ground: Ground): Spot {
  const spot = { x: box.x - Math.cos(a) * 0.5, y: box.y - Math.sin(a) * 0.5, a }
  const [x, y] = behind(spot, gateAt(ground, spot, manners[robot].girth.round))
  return { x, y, a }
}
/** Where it stands and which way it looks at the end of a plan. */
export const endOfPlan = (plan: HumanoidPlan): Spot => {
  const feet = plan.first.map((f, side) => plan.steps.findLast((s) => s.foot === side)?.to ?? f)
  return { x: (feet[0].x + feet[1].x) / 2, y: (feet[0].y + feet[1].y) / 2, a: (feet[0].a + feet[1].a) / 2 }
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
export function faultIn(plan: HumanoidPlan, others: readonly Thing[], { from, onto }: { from: string; onto: string }, step = LOOK, [begin, end]: readonly [number, number] = [0, plan.seconds]): Fault | null {
  const { robot } = plan
  const [box, goal] = [plan.box!, plan.goal!]
  const [first, last] = [[boxThing(box)], [boxThing(goal)]]
  const lift = plan.stages.find((s) => s.kind === 'lift')!
  const release = plan.stages.find((s) => s.kind === 'release')!
  const close = plan.stages.find((s) => s.kind === 'reach')!
  const rise = plan.stages.find((s) => s.kind === 'rise')!
  let before: number[] | null = null
  let pace: number[] | null = null
  // The box where it stands before and after is only there some of the time, so it is looked at apart.
  const all = new Lookout(robot, others)
  const alone = new Map<string, Lookout>()
  let feet: Point2[] | null = null
  const count = Math.ceil((end - begin) / step)
  for (let i = 0; i <= count; i++) {
    const time = Math.min(end, begin + i * step)
    looked()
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
    const load = held && { ...held, ...(held.on && { on: held.on === 'from' ? from : onto }) }
    // The box as something that stands there, before it is taken and after it is put down.
    const still = time < lift.start ? first : time >= release.start ? last : []
    const near = new Set<string>()
    const atBox = (time > close.start && time < lift.start + lift.seconds) || (time > release.start - 2 && time < rise.start + rise.seconds)
    if (atBox) for (const id of [from, onto, box.id]) near.add(id)
    const touching = time > close.start + close.seconds * 0.5 && time < rise.start + rise.seconds * 0.5
    const soles = solesAt(plan, time).map(({ pose }): Point2 => [pose.pos[0], pose.pos[1]])
    const stride = feet && step <= LOOK ? Math.max(...soles.map((p, i) => Math.hypot(p[0] - feet![i][0], p[1] - feet![i][1]))) : 0
    feet = soles
    const key = still === first ? 'first' : 'last'
    if (still.length && !alone.has(key)) alone.set(key, new Lookout(robot, still))
    const hit = all.look(m, load, near, 0.001, stride) ?? (still.length ? alone.get(key)!.look(m, null, near, 0.001, stride, touching ? 0 : CLEARANCE) : null)
    if (hit) return { time, what: 'hit', hit }
    if (m.stands[0] && m.stands[1] && !walking(plan, time)) {
      const gripping = time >= lift.start - TAKES.settle && time < release.start + TAKES.settle
      const weight = load ?? (gripping ? { size: box.size, weight: weightOf(box), at: poseOf(time < lift.start + 1 ? box : goal) } : null)
      // While the box still rests on something, its weight can be on either.
      const rest = time < lift.start + lift.seconds ? box.z : goal.z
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

const girths = new WeakMap<Ride, Girth>()
/** The room it takes while it carries a box, a little more than it needs. */
function girthOf(robot: HumanoidId, ride: Ride, box: Item): Girth {
  let found = girths.get(ride)
  if (!found) {
    const model = humanoids[robot]
    const { body } = ride.stance
    const { side, round } = manners[robot].girth
    const load = boxCorners(robot, box, ride)
    const points = [...bodySolids(model, bodyPoses(model, body)).links.flat().flatMap((s) => s.points), ...load]
    found = points.reduce((g, [x, y]) => ({ side: Math.max(g.side, Math.abs(y) + 0.05), round: Math.max(g.round, Math.hypot(x, y) + 0.04) }), { side: side - 0.04, round })
    girths.set(ride, found)
  }
  return found
}
function boxCorners(robot: HumanoidId, box: Item, { stance, hold }: Ride) {
  const chest = chestOf(humanoids[robot], { root: stance.body.root, waist: [0, 0, 0] })
  return boxSolid(box.size, within(chest, boxInHands(robot, hold.grip, stance.arms))).points
}

/** Heights and angles for the palms on the box, the usual ones first. Near the floor the fingers point down and take it higher up. */
const usualHolds: [high: number, down: number][] = [[0.5, 0.4], [0.5, 0.6], [0.68, 0.4], [0.5, 0.2], [0.68, 0.6], [0.5, 0.8], [0.68, 0.2], [0.5, 0], [0.68, 0.8]]
const lowHolds: [high: number, down: number][] = [[0.76, 0.75], [0.76, 0.9], [0.86, 1.05], [0.76, 0.6], [0.86, 0.9], [0.76, 1.05], [0.66, 0.75], [0.66, 0.9], [0.66, 0.6], [0.66, 1.05], [0.55, 0.75], [0.55, 0.9]]
/** A flat box is taken at its upper edge, so that there is room for the hands above the table. */
const flatHolds: [high: number, down: number][] = [[0.75, 0.2], [0.95, 0.2], [0.75, 0], [0.95, 0], [0.95, 0.4], [0.75, 0.4], [0.95, 0.6], [0.95, 0.75], [0.95, 0.9]]
const holdsFor = (robot: HumanoidId, tall: number, ...heights: number[]) => {
  const low = Math.min(...heights) < 0.38 * manners[robot].hip
  return tall < 0.19 ? (low ? [...flatHolds].sort((a, b) => b[1] - a[1]) : flatHolds) : low ? lowHolds : usualHolds
}
/** Looks after which it stops and says what it knows. No clock: see work.ts. */
export const LIMIT = looks(30_000)

const levels = new Map<string, boolean>()
/**
 * Can it take a box like this one at a height, or put it there, with nothing else around? It has to
 * stand there with both palms on the box, and lift it from there to where it carries it. The same
 * for every such box, so it is kept.
 */
function canAt(robot: HumanoidId, box: Item, z: number, stride: Stride): boolean {
  if (z < LOWEST - 1e-9 || z + OVER > manners[robot].hip + Math.max(...UPS)) return false
  const key = JSON.stringify([robot, box.size, weightOf(box), z, stride.length])
  let found = levels.get(key)
  if (found === undefined) {
    const at: Item = { ...box, x: 0, y: 0, z, turn: 0 }
    // From the other side it is the same, so half of the holds are enough.
    const holds = holdsFor(robot, box.size[2], z).flatMap(([high, down]) => holdsOf(box.size, [down], high).filter((h) => h.facing < Math.PI * 0.9))
    found = forFree(() => holds.some((hold) => {
      const rides = ridesFor(robot, box, hold, stride).filter((r) => clears(r, z)).slice(0, 12)
      return rides.length > 0 && [...take(waysToStand(robot, at, hold, hold.facing, [], ''), 6)].some((w) => rides.some((r) => LEADS.some((lead) => canMove(robot, hold, w, r, lead))))
    }))
    if (levels.size > 500) levels.clear()
    levels.set(key, found)
  }
  return found
}

/** From which side it takes the box, and how it stands at the destination: the same way round, or the box turned by half a turn. */
interface Side {
  across: 0 | 1
  facing: number
  flip: 0 | 1
  a: number
  b: number
  goal: Item
  cost: number
}

const badSize = (robot: HumanoidId, box: Item): Refusal => {
  const { name } = humanoidCatalog[robot]
  const { across, tall } = HANDS[robot]
  const mm = (range: readonly number[]) => range.map((v) => Math.round(v * 1000)).join(' to ')
  return { ok: false, cause: 'size', blocker: null, why: `${name} cannot hold ${itemName(box)}, which is ${mm(box.size).replaceAll(' to ', ' × ')} mm. It holds boxes that are ${mm(across)} mm wide between its palms and ${mm(tall)} mm high.` }
}
/** What is wrong with the box itself, wherever it is: its weight or its size. */
export function wrongBox(robot: HumanoidId, box: Item): Refusal | null {
  const limit = humanoidSpecs[robot].payload.value
  if (weightOf(box) > limit + 1e-9) return { ok: false, cause: 'heavy', blocker: null, why: `${itemName(box)} weighs ${kg(weightOf(box), limit)}. ${humanoidCatalog[robot].name} lifts up to ${kg(limit)}.` }
  const { across, tall } = HANDS[robot]
  const [w, d, h] = box.size
  return ![w, d].some((v) => v >= across[0] - 1e-9 && v <= across[1] + 1e-9) || h < tall[0] - 1e-9 || h > tall[1] + 1e-9 ? badSize(robot, box) : null
}
/** Can it put a box like this one at a height, with nothing else around? */
export const reachesUpTo = (robot: HumanoidId, box: Item, z: number, speed: number): boolean => canAt(robot, box, z, strideFor(robot, speed))

export function planCarry(input: CarryInput, hints: readonly Hint[] = [], tell?: (share: number) => void, most = LIMIT): CarryResult {
  const { robot, items, stand } = input
  const stride = strideFor(robot, input.speed)
  const name = humanoidCatalog[robot].name
  const box = items.find((i) => i.id === input.box)!
  const onto = items.find((i) => i.id === input.onto)!
  const under = supportOf(box, items)
  const from = under?.id ?? ''
  const part = itemName(box)
  const no = (cause: CarryCause, why: string, more: Partial<Refusal> = {}): Refusal => ({ ok: false, cause, why, blocker: null, ...more })

  // What can be said without looking for any movement comes first.
  const wrong = wrongBox(robot, box)
  if (wrong) return wrong
  const cannotHold = () => badSize(robot, box)
  const h = box.size[2]
  const [rider] = ridersOf(box.id, items)
  if (rider) return no('covered', `${itemName(items.find((i) => i.id === rider)!)} stands on ${part}, so ${name} cannot take it yet.`, { blocker: rider })
  const rest = items.filter((i) => i.id !== box.id)
  const taken = rest.find((o) => o.id !== onto.id && itemsOverlap(input.goal, o))
  if (taken) return no('taken', `${itemName(taken)} already stands where ${part} should go.`, { blocker: taken.id })

  // Then the heights, which nothing else in the cell can change. First where the box is, then where it goes.
  for (const end of ['part', 'spot'] as const) if (!canAt(robot, box, end === 'part' ? box.z : input.goal.z, stride)) return wrongHeight(end)

  const others = thingsOf(rest, stand, input.arm)
  const ground = groundOf(rest, stand, postsOf(stand, input.arm))
  const { girth } = manners[robot]
  const start: Point2 = [input.start.x, input.start.y]
  /** In front of a box, seen along `a`, with room to turn there. */
  const gate = (spot: Spot, round: number): number => gateAt(ground, spot, round)
  const spotAt = (item: Item, a: number, d: number): Spot => ({ x: item.x - Math.cos(a) * d, y: item.y - Math.sin(a) * d, a })
  const fits = (item: Item, a: number) => {
    const spot = spotAt(item, a, 0.5)
    return AWAY.some((d) => roomToStand(spotAt(item, a, d), others)) && roomAt(ground, ...behind(spot, gate(spot, girth.round))) > girth.side * 0.8
  }

  // Sides with room to stand and a way from one to the other, the shortest first.
  const flipped: Item = { ...input.goal, turn: wrapTurn(input.goal.turn + 180) }
  const front = Math.max(...box.size.slice(0, 2)) + 0.3
  const wide: Girth = { side: girth.side, round: Math.max(girth.round, front) }
  let [canPick, canDrop] = [false, false]
  let wayTo: 'part' | 'spot' | null = null
  const sides = holdsOf(box.size, [0], 0.5).flatMap(({ across, facing }) => {
    const a = toRad(box.turn) + facing
    if (input.facing !== undefined && Math.abs(wrapAngle(a - input.facing)) > 1e-6) return []
    if (!fits(box, a)) return []
    canPick = true
    return ([0, 1] as const).flatMap((flip): Side[] => {
      const goal = flip ? flipped : input.goal
      const b = toRad(goal.turn) + facing
      if (!fits(goal, b)) return []
      canDrop = true
      const [p, q] = [spotAt(box, a, 0.5), spotAt(goal, b, 0.5)].map((s) => behind(s, gate(s, wide.round)))
      const [inn, over] = [findWay(ground, start, p, girth), findWay(ground, p, q, wide) ?? findWay(ground, p, q, girth)]
      if (!inn || !over) {
        wayTo ??= inn ? 'spot' : 'part'
        return []
      }
      return [{ across, facing, flip, a, b, goal, cost: tidy(length([start, ...inn, p]) + length([p, ...over, q]) + 0.3 * across) }]
    })
  }).sort((x, y) => x.cost - y.cost)
  const where = (end: 'part' | 'spot') => (end === 'part' ? part : `the spot on ${itemName(onto)}`)
  const blocked = (end: 'part' | 'spot'): Refusal => {
    const item = end === 'part' ? box : input.goal
    const goals = holdsOf(box.size, [0], 0.5).map((h) => spotAt(item, toRad(item.turn) + h.facing, 0.5)).map((s) => behind(s, gate(s, girth.round)))
    const widest = Math.max(...goals.map((g) => widestWay(ground, end === 'part' ? start : [box.x, box.y], g, girth)))
    const needs = Math.round(girth.side * 20) * 100
    const near = nearestTo(rest, end === 'part' ? start : [box.x, box.y], [item.x, item.y], [from, onto.id])
    return no('way', `${name} finds no free way to ${where(end)}. It needs a lane about ${needs} mm wide${widest > 0.1 && widest * 1000 < needs ? `, and the widest one has about ${Math.round(widest * 20) * 50} mm` : ''}.`, { end, blocker: near })
  }
  if (!canPick || !canDrop) {
    const end = canPick ? 'spot' : 'part'
    const [at, base] = end === 'part' ? [box, under] : [input.goal, onto]
    const alone = base ? thingsOf([base], null) : []
    if (base && !holdsOf(box.size, [0], 0.5).some((h) => AWAY.some((d) => roomToStand(spotAt(at, toRad(at.turn) + h.facing, d), alone)))) return tooFarIn(end)
    return no('room', `There is no room for ${name} to stand in front of ${where(end)}.`, { end, blocker: nearestThing(rest, end === 'part' ? box : input.goal, [from, onto.id]) })
  }
  if (!sides.length) return blocked(wayTo ?? 'part')

  const known = new Map<string, Way[]>()
  const waysAt = (end: 'pick' | 'drop', side: Side, hold: Hold) => {
    const key = `${end} ${hold.across} ${hold.facing} ${end === 'drop' ? side.flip : ''} ${hold.down} ${hold.grip.palms[0].pos[2]}`
    let list = known.get(key)
    if (!list) known.set(key, (list = [...take(end === 'pick' ? waysToStand(robot, box, hold, side.a, others, from) : waysToStand(robot, side.goal, hold, side.b, others, onto.id), 14)]))
    return list
  }
  const budget = allowance(most)
  const seen = { pick: false, drop: false, held: false, ride: false, blocked: false }
  let fault: { plan: HumanoidPlan; fault: Fault } | null = null
  /** The higher one of what it stands on and what it goes to. */
  const top = Math.max(box.z, input.goal.z)
  /** Ways to carry it for a hold. When the best one is lower than a table or lifts the elbows, there is one for the way and one for the table. */
  const ridesOver = (hold: Hold): Rides[] => {
    const all = ridesFor(robot, box, hold, stride)
    const high = all.filter((r) => clears(r, top)).slice(0, 60)
    const same = high.map((r) => ({ pick: r, way: r, drop: r }))
    if (!high.length || (clears(all[0], top) && all[0].hang > RELAXED)) return same
    // At the chest with the elbows down. The higher the box, the more a grip with the fingers down lifts them.
    const strain = (r: Ride) => tidy(r.cost + 1.5 * Math.max(0, 0.85 - r.hang) + 3 * Math.max(0, 1.02 * manners[robot].hip - r.height))
    const easy = all.toSorted((a, b) => strain(a) - strain(b)).slice(0, 12)
    const low = high.slice(0, 6).flatMap((r): Rides[] => {
      const way = easy.find((l) => canStroll(robot, box, l, stride) && canBring(robot, hold, r, l))
      return way ? [{ pick: clears(way, box.z) ? way : r, way, drop: clears(way, input.goal.z) ? way : r }] : []
    })
    return [...low, ...same]
  }

  /** Tries ways to stand at both ends with ways to carry it, until one plan has nothing wrong. */
  const attempt = (side: Side, hold: Hold, picks: Way[], drops: Way[], list: Rides[]): CarryResult | null => {
    const tucks = [box, side.goal].map((i) => [...tuckedArms(robot, box, hold, i.z)])
    if (!tucks[0].length || !tucks[1].length) return null
    let tries = 0
    for (const rides of list) {
      if (budget.over()) return null
      // Only ways that the arms can follow are worth a closer look.
      const lifts = movesFor(robot, hold, picks, rides.pick)
      const lowers = lifts.length ? movesFor(robot, hold, drops, rides.drop) : []
      if (!lowers.length) continue
      const loaded = Object.values(rides).map((r: Ride) => girthOf(robot, r, box)).reduce((a, b) => ({ side: Math.max(a.side, b.side), round: Math.max(a.round, b.round) }))
      /** False when there is no way over the floor, null when the way is too short to bring the box down and up again. */
      const route = (pick: Move, drop: Move, extra: number, tuck: Pair<Pair<number[]>>): HumanoidPlan | null | false => {
        const [free, full] = [girth, loaded].map((g) => ({ side: g.side + extra, round: g.round + extra }))
        const { back } = input
        // From where it waits it only has to step ahead.
        const ahead = back ? aheadOf(input.start, pick.spot) : null
        const backs: Choice['backs'] = [ahead ?? gate(pick.spot, free.round), gate(pick.spot, full.round), gate(drop.spot, full.round), back ? gate(drop.spot, free.round) : BACK]
        const inn = ahead === null ? findWay(ground, start, behind(pick.spot, backs[0]), free) : []
        const over = findWay(ground, behind(pick.spot, backs[1]), behind(drop.spot, backs[2]), full)
        const home = back ? findWay(ground, behind(drop.spot, backs[3]), [back.x, back.y], free) : []
        return inn && over && home ? assemble({ ...input, goal: side.goal }, stride, { hold, pick, drop, rides, tuck, ways: [inn, over, home], backs }) : false
      }
      const time = (plan: HumanoidPlan, kind: Stage) => plan.stages.find((s) => s.kind === kind)!
      const ends = { from, onto: onto.id }
      const spoiled = (plan: HumanoidPlan | null, bad: Fault | null) => {
        if (plan && bad) fault = { plan, fault: bad }
        return ++tries > 16 || budget.over()
      }
      /** Wide steps first: what is wrong shows up sooner. */
      const look = (plan: HumanoidPlan, a: number, b: number) => faultIn(plan, others, ends, 0.12, [Math.max(0, a), b]) ?? faultIn(plan, others, ends, 0.03, [Math.max(0, a), b])
      for (const pick of lifts) {
        // Taking the box is looked at first. It does not depend on how the box is put down.
        let ready: Pair<number[]> | null = null
        for (const t of tucks[0]) {
          const plan = route(pick, lowers[0], 0, [t, tucks[1][0]])
          if (plan === null) break
          if (!plan) {
            seen.blocked = true
            return null
          }
          // The hands are up already during the last steps.
          const bad = look(plan, time(plan, 'reach').start - 1.4, time(plan, 'carry').start)
          if (!bad) {
            ready = t
            break
          }
          if (spoiled(plan, bad)) return null
          if (bad.time > time(plan, 'reach').start + TAKES.reach) break // the hands are there, so it is not because of how they got there
        }
        if (!ready) continue
        for (const drop of lowers) {
          let done: Pair<number[]> | null = null
          for (const t of tucks[1]) {
            const plan = route(pick, drop, 0, [ready, t])
            if (!plan) break
            const bad = look(plan, time(plan, 'lower').start, plan.seconds)
            if (!bad) {
              done = t
              break
            }
            if (spoiled(plan, bad)) return null
            if (bad.time < time(plan, 'rise').start) break
          }
          if (!done) continue
          // Then the ways in between, wider around the corners when it would touch something, and all of it in the finest steps.
          for (const extra of [0, 0.1]) {
            const plan = route(pick, drop, extra, [ready, done])
            if (!plan) break
            const bad = faultIn(plan, others, ends, 0.03, [0, time(plan, 'lower').start]) ?? faultIn(plan, others, ends)
            if (!bad) return { ok: true, plan, hint: { hold, pick: { lean: pick.lean, away: pick.away }, drop: { lean: drop.lean, away: drop.away }, rides } }
            if (spoiled(plan, bad)) return null
            if (bad.hit?.what !== 'thing' && bad.hit?.what !== 'box-thing') break
          }
          break
        }
        break
      }
    }
    return null
  }

  const holds = holdsFor(robot, h, box.z, input.goal.z)
  // The boxes before were like this one: the same grip and the same postures are likely to work again.
  for (const side of sides) {
    for (const hint of hints) {
      if (side.across !== hint.hold.across || side.facing !== hint.hold.facing) continue
      const picks = [...waysToStand(robot, box, hint.hold, side.a, others, from, hint.pick)]
      const drops = picks.length ? [...waysToStand(robot, side.goal, hint.hold, side.b, others, onto.id, hint.drop)] : []
      const result = drops.length && attempt(side, hint.hold, picks, drops, [hint.rides])
      if (result) return result
    }
  }
  // In production every box is the same and comes from the same place, so only its new place is open.
  if (input.facing !== undefined) {
    for (const hint of hints) {
      for (const side of sides) {
        if (budget.over()) break
        if (side.across !== hint.hold.across || side.facing !== hint.hold.facing) continue
        const picks = [...waysToStand(robot, box, hint.hold, side.a, others, from, hint.pick)]
        const drops = picks.length ? waysAt('drop', side, hint.hold) : []
        const result = drops.length && attempt(side, hint.hold, picks, drops, clears(hint.rides.drop, side.goal.z) ? [hint.rides] : ridesOver(hint.hold))
        if (result) return result
      }
    }
  }
  // First the usual ways to hold it from every side, then the others.
  let done = 0
  for (const part of [holds.slice(0, 3), holds.slice(3)]) {
    for (const side of sides.slice(0, 6)) {
      for (const [high, down] of part) {
        if (budget.over()) break
        tell?.(Math.min(0.95, ++done / 12))
        const hold = holdsOf(box.size, [down], high).find((h) => h.across === side.across && h.facing === side.facing)!
        const picks = waysAt('pick', side, hold)
        if (picks.length) seen.pick = true
        const drops = picks.length ? waysAt('drop', side, hold) : []
        if (drops.length) seen.drop = true
        if (!picks.length || !drops.length) continue
        const list = ridesOver(hold)
        seen.held = true
        if (list.length) seen.ride = true
        const result = list.length ? attempt(side, hold, picks, drops, list) : null
        if (result) return result
      }
    }
  }

  if (seen.held && !seen.ride) return cannotHold()
  // Only what does not work from any side is to blame, and the box comes before its destination. When each
  // of them works alone, it is the two together.
  const works = (item: Item, on: string) => holds.some(([high, down]) => holdsOf(box.size, [down], high).some((h) => {
    const a = toRad(item.turn) + h.facing
    return !budget.over() && fits(item, a) && canStand(robot, item, h, a, others, on)
  }))
  // When the search ended before this was clear, nobody is blamed.
  if (!seen.pick && !works(box, from) && !budget.over()) return outOfReach('part')
  if (!seen.drop && !works(input.goal, onto.id) && !budget.over()) return outOfReach('spot')
  if (!fault && seen.blocked) return blocked('spot')
  if (fault) {
    const { plan, fault: { time, what, hit } } = fault as { plan: HumanoidPlan; fault: Fault }
    const { kind } = plan.stages.findLast((s) => s.start <= time)!
    const when = kind === 'walk' ? `On the way to ${part}` : ['reach', 'grip', 'lift'].includes(kind) ? `At ${part}` : kind === 'carry' ? 'On the way to the destination' : 'At the destination'
    const what2 = what === 'hit' ? hitPhrase(robot, hit!, box, items) : what === 'balance' ? 'it would tip over' : 'its arms do not reach far enough'
    return no('tight', `${when}, ${what2}. Other ways to stand and to hold it did not help.`, { end: ['walk', 'reach', 'grip', 'lift'].includes(kind) ? 'part' : 'spot', blocker: hit && 'id' in hit && hit.id !== ROBOT && hit.id !== ARM ? hit.id : null })
  }
  return no('tight', `${name} finds no way to hold ${part} that works at both places.`)

  function tooFarIn(end: 'part' | 'spot'): Refusal {
    const [at, base] = end === 'part' ? [box, under!] : [input.goal, onto]
    return no('edge', `${end === 'part' ? `The middle of ${part}` : 'The spot'} is ${Math.round(edgeOf(at, base) * 1000)} mm from the edge of ${itemName(base)}. ${name} cannot reach that far over it.`, { end })
  }
  function wrongHeight(end: 'part' | 'spot'): Refusal {
    const z = end === 'part' ? box.z : input.goal.z
    const middle = manners[robot].hip * 0.7
    const low = z < middle
    // The nearest height that works, in steps of 50 mm.
    let works = low ? Math.max(LOWEST, z) : Math.min(z, manners[robot].hip + Math.max(...UPS) - OVER)
    works = (low ? Math.ceil(works * 20 - 1e-6) : Math.floor(works * 20 + 1e-6)) / 20
    while (Math.abs(works - middle) > 0.05 && !canAt(robot, box, works, stride)) works += low ? 0.05 : -0.05
    const what = z > 0.005 ? `${Math.round(z * 1000)} mm is too ${low ? 'low' : 'high'} for ${name} with ${part}` : `${part} stands on the floor. That is too low for ${name} to take it with both hands and stand up again`
    return no('height', `${what}. ${low ? 'From' : 'Up to'} about ${Math.round(works * 1000)} mm works.`, { end })
  }
  /** The height is right, so it is the edge or what stands around. */
  function outOfReach(end: 'part' | 'spot'): Refusal {
    const at = end === 'part' ? box : input.goal
    const base = end === 'part' ? under : onto
    if (base) {
      const support = thingsOf([base], null)
      const near = holds.slice(0, 4).some(([high, down]) => holdsOf(box.size, [down], high).some((h) => canStand(robot, at, h, toRad(at.turn) + h.facing, support, base.id)))
      if (!near) return tooFarIn(end)
    }
    return no('room', `There is no room for ${name} to stand in front of ${where(end)} and to put its hands on both sides of the box.`, { end, blocker: nearestThing(rest, at, [from, onto.id]) })
  }
}
/** Metres from the middle of an item to the nearest edge of what it stands on. */
export function edgeOf(at: Pick<Item, 'x' | 'y'>, base: Item): number {
  const [x, y] = toItem(base, at.x, at.y)
  return Math.min(base.size[0] / 2 - Math.abs(x), base.size[1] / 2 - Math.abs(y))
}
/** The thing beside an item that is closest to it, for the message. */
function nearestThing(items: readonly Item[], at: Pick<Item, 'x' | 'y'>, not: string[]): string | null {
  const far = (i: Item) => roomAt(groundOf([i], null), at.x, at.y)
  const near = items.filter((i) => !not.includes(i.id) && i.z < 0.3).sort((a, b) => far(a) - far(b))[0]
  return near && far(near) < 1.5 ? near.id : null
}
/** What stands closest to the straight line between two points. */
function nearestTo(items: readonly Item[], [ax, ay]: Point2, [bx, by]: Point2, not: string[]): string | null {
  const off = (i: Item) => {
    const g = groundOf([i], null)
    return Math.min(...Array.from({ length: 11 }, (_, k) => roomAt(g, ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10)))
  }
  return items.filter((i) => !not.includes(i.id) && i.z < 0.3).sort((a, b) => off(a) - off(b))[0]?.id ?? null
}
const length = (way: Point2[]) => way.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - way[i - 1][0], p[1] - way[i - 1][1]) : 0), 0)
function* take<T>(from: Generator<T>, count: number): Generator<T> {
  let n = 0
  for (const v of from) {
    yield v
    if (++n >= count) return
  }
}
/** Is the floor free at a spot? A quick look before anything is worked out. */
const roomToStand = ({ x, y }: Spot, things: readonly Thing[]) => !things.some((t) => t.solids.some((s) => s.low && s.high && s.low[2] < 1.2 && x > s.low[0] + 1e-6 && x < s.high[0] - 1e-6 && y > s.low[1] + 1e-6 && y < s.high[1] - 1e-6))
