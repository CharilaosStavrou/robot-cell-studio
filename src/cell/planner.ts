/**
 * Turns a task into movements, before anything plays.
 *
 * Every movement is one smooth track. Its joints stay inside their limits and speeds, and the
 * very track that will play is checked for collisions from end to end, with the part in the
 * gripper. When the direct way is blocked, higher lifts and other routes are tried. When none
 * is free there is no plan, only the name of what is in the way.
 */
import { solid } from '../collision/arm.ts'
import { toolPose } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { POSITION_TOLERANCE, ROTATION_TOLERANCE, solveLocal, solvePostures } from '../kinematics/ik.ts'
import { add, clamp, norm, quatConj, quatFromAxisAngle, quatMul, rotate, rotationError, scale, sub, toRad } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import type { RobotModel } from '../kinematics/model.ts'
import { GRIPPER_CLOSED, armModel, fingerGap, gripAngle, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { vacuumSpecs } from '../robots/catalog.ts'
import { STAND_HEIGHT, isFree, itemsOverlap, loadCorners, obstacles, poseHits } from './check.ts'
import type { ArmHits, Obstacle, Place } from './check.ts'
import { SEEDS, gripPoses, gripSides, placedPart, reachPart } from './fit.ts'
import { itemsAfter, validMoves } from './job.ts'
import type { Move, StepKind } from './job.ts'
import { humanoidOf, itemName, toCell, toItem } from './items.ts'
import type { Item } from './items.ts'
import { poseAt } from './drive.ts'
import type { Tight } from './drive.ts'
import { carry } from './route.ts'
import type { Pose2, Route } from './route.ts'
import { checkPart } from './load.ts'
import { ridersOf } from './place.ts'
import { CHECK_STEP, SPEED, leverOf } from './swing.ts'
import { ASSUMED, alongTrack, limitsOf, makeTrack, trackAt } from './track.ts'
import type { Track } from './track.ts'
import { withWalker } from './walker.ts'
import type { Walker, Walking } from './walker.ts'
import { armPhrases } from './words.ts'

/** Everything a plan depends on. When any of it changes, the plan is outdated. */
export interface PlanInput {
  robot: RobotId
  gripper: boolean
  /** Which gripper, when it is not the 2F-85. */
  hand?: Hand
  closed: boolean
  /** Where the arm starts, and where it returns to. */
  joints: number[]
  place: Place
  items: Item[]
  moves: Move[]
  /** The path of the mobile robot, when it drives. */
  route?: Route
}

/** One movement, or a pause of the arm while the fingers work. */
export interface Leg {
  seconds: number
  track: Track | null
  /** Angle of the fingers at the start and at the end. With cups, 1 is suction and 0 is none. */
  grip: [number, number]
}
export interface Step {
  /** Which move of the task it belongs to. The return at the end has the number of moves. */
  move: number
  kind: StepKind
  start: number
  seconds: number
  legs: Leg[]
  /** Why it does not go the direct way. */
  note?: string
  /** Where the point between the fingers goes, in the cell frame. */
  path: Vec3[]
}
/** What the mobile robot does for a while. */
export interface Stretch {
  /** `served` is while the arm works on it, `hand` a stop for loading that is not simulated. */
  kind: 'drive' | 'turn' | 'served' | 'hand' | 'wait'
  start: number
  seconds: number
  /** The point it stands at or leaves from. */
  node: number
  /** Only while it moves. */
  poses?: Pose2[]
  dt?: number
  /** Where it stands otherwise. */
  at: Pose2
}
export interface Trip {
  id: string
  stretches: Stretch[]
  /** The tightest place on the way, when it is narrower than MiR recommends. */
  tight: Tight | null
  /** Seconds that the arm waits for the mobile robot, and that the mobile robot waits. */
  waits: { arm: number; mir: number }
}
export interface Plan {
  robot: RobotId
  hand?: Hand
  place: Place
  steps: Step[]
  seconds: number
  /** The items before the first move, after it, and so on. */
  worlds: Item[][]
  /** For each move: the part, and how it sits in the gripper. */
  loads: { id: string; pos: Vec3; quat: Quat }[]
  /** The pose of the arm before the first step. */
  begin: { joints: number[]; grip: number }
  mir?: Trip
  /** What the humanoid does, when some of the moves are its own. */
  walker?: Walker
}
export type Cause =
  | 'empty' | 'no-gripper' | 'start' | 'load' | 'covered' | 'taken' | 'reach' | 'way'
  /** These four are about the mobile robot: a blocked path, a missing or late station, and what it carries. */
  | 'drive' | 'station' | 'order' | 'top'
  /** These are about the humanoid: the box itself, where it stands, room for the robot, and the arm in its way. */
  | 'heavy' | 'size' | 'height' | 'edge' | 'room' | 'tight' | 'between'
export interface Failure {
  ok: false
  cause: Cause
  /** The move that does not work, and the end of it for a reach problem. */
  move: number
  end?: 'part' | 'spot'
  why: string
  /** The item in the way, when there is one. */
  blocker: string | null
  /** For a blocked path: the point it comes after, and where the mobile robot would touch something. */
  after?: number
  bump?: Pose2
  /** Everything where it stands at that moment, when the mobile robot has moved. */
  world?: Item[]
  /** A pose of the arm that would solve it. */
  joints?: number[]
  /** For a humanoid in production: the place on the pallet that does not work, counted from 0. The ones before it do. */
  place?: number
}
export type PlanResult = { ok: true; plan: Plan } | Failure

/** Distance kept to everything while travelling. It is half a check step, so nothing slips between two checks. */
export const CLEARANCE = CHECK_STEP / 2
/** Heights to lift to, in metres: the usual one, higher ones, and a low one where there is little room above. */
const LIFTS = [0.1, 0.2, 0.35, 0.5, 0.06]
/** Checks along the straight lines at a part, where things are close together. */
const NEAR_STEP = 0.005
const KNOT = 0.02
const MAX_PAIRS = 12
/** Number of poses that may be checked for one move. It bounds how long a "no" takes. */
const BUDGET = 9000

/** The smallest difference in cost that counts for a planner that is `steady`, in seconds or radians. */
const TIE = 1e-7

/** The same shape of the arm, with full turns taken out where the joint limits allow it. */
function unwind(robot: RobotId, q: readonly number[], near: readonly number[], tie = 0): number[] {
  return q.map((v, j) => {
    const { min, max } = models[robot].joints[j]
    const turns = [-2, -1, 0, 1, 2].map((k) => v + k * 2 * Math.PI).filter((t) => t >= min && t <= max)
    return turns.reduce((best, t) => (Math.abs(t - near[j]) < Math.abs(best - near[j]) - tie ? t : best), v)
  })
}

const between = (a: Pose, b: Pose, t: number): Pose => {
  const turn = rotationError(a.quat, b.quat)
  const angle = norm(turn)
  return {
    pos: add(a.pos, scale(sub(b.pos, a.pos), t)),
    quat: angle < 1e-9 ? b.quat : quatMul(quatFromAxisAngle(scale(turn, 1 / angle), angle * t), a.quat),
  }
}
const raised = (p: Pose, h: number): Pose => ({ pos: [p.pos[0], p.pos[1], p.pos[2] + h], quat: p.quat })

/** What the arm carries or does not carry on a stretch, and what it must not touch. */
interface Scene {
  world: Obstacle[]
  grip: number
  load: { corners: Vec3[]; pos: Vec3; quat: Quat; radius: number } | null
}
type Stage = 'pick' | 'drop' | 'approach' | 'carry'
const STAGES: Stage[] = ['pick', 'drop', 'approach', 'carry']
const WHERE: Record<Stage, string> = {
  pick: 'At the part',
  drop: 'At the destination',
  approach: 'On the way to the part',
  carry: 'On the way to the destination',
}

export class Planner {
  readonly robot: RobotId
  readonly place: Place
  readonly pace: number
  readonly hand: Hand | undefined
  readonly model: RobotModel
  /** A pose that is known to be free. The way round leads through it first, when there is one. */
  via: number[] | null = null
  /** How many free ways to compare before the quickest one is taken. A movement that repeats all day deserves more. */
  choices = 1
  /** The pose it has to go to afterwards, so that a way that ends far from it counts as slower. */
  homeward: number[] | null = null
  /**
   * Two ways are often equally good, such as a wrist turned half a turn to either side. Then the
   * last digit of a sine chooses, in which browsers differ. A steady planner always chooses the
   * same one. It is on wherever a humanoid is in the cell, and with the vacuum gripper, which is
   * square and so looks the same after a quarter turn. All other cells keep the plans they had.
   */
  steady = false
  private readonly levers
  private readonly near
  private readonly far
  private left = 0
  private blocked = new Map<Stage, Map<string, { count: number; item: string | null }>>()

  /** `pace` is the share of the joint speed in the data sheet. The tool gets faster and slower with it. */
  constructor(robot: RobotId, place: Place, pace = SPEED, hand?: Hand) {
    this.robot = robot
    this.place = place
    this.pace = pace
    this.hand = hand
    this.steady = hand !== undefined
    this.model = armModel(robot, true, hand)
    this.levers = leverOf(models[robot], hand)
    this.near = limitsOf(robot, pace, ASSUMED.near * (pace / SPEED))
    this.far = limitsOf(robot, pace, ASSUMED.travel * (pace / SPEED))
  }

  /** Which of two costs comes first. */
  private order(a: number, b: number): number {
    return this.steady ? Math.round(a / TIE) - Math.round(b / TIE) : a - b
  }
  /** Which way something turns: 1 or -1. */
  private side(turn: number): number {
    return this.steady ? (turn < -TIE ? -1 : 1) : Math.sign(turn || 1)
  }
  /** Postures that are equally far away come in no fixed order from the solver. */
  private inOrder(list: number[][]): number[][] {
    if (!this.steady) return list
    const first = (a: number[], b: number[]) => a.map((v, j) => Math.round((v - b[j]) * 1e4)).find((d) => d !== 0) ?? 0
    return list.toSorted(first)
  }
  private unwind(q: readonly number[], near: readonly number[]): number[] {
    return unwind(this.robot, q, near, this.steady ? TIE : 0)
  }

  hits(q: readonly number[], s: Scene, margin: number, grip = s.grip): ArmHits | null {
    this.left--
    let load = null
    if (s.load) {
      const tool = toolPose(this.model, q)
      const { pos, quat, corners } = s.load
      load = solid(corners.map((c) => add(tool.pos, rotate(tool.quat, add(pos, rotate(quat, c))))))
    }
    const hits = poseHits(this.robot, q, grip, s.world, load, margin, this.hand)
    return isFree(hits) ? null : hits
  }

  /** Poses along a track, so close that no point of the arm or the part moves more than `step` between two. */
  private samples(track: Track, step: number, extra: number): number[][] {
    const out = [alongTrack(track, 0)]
    let [at, stride] = [0, 0.05]
    while (at < 1) {
      const to = Math.min(1, at + stride)
      const q = alongTrack(track, to)
      const last = out.at(-1)!
      const way = q.reduce((sum, v, j) => sum + Math.abs(v - last[j]) * (this.levers[j] + extra), 0)
      if (way > step && stride > 1e-4) {
        stride *= Math.max(0.2, (0.9 * step) / way)
        continue
      }
      out.push(q)
      at = to
      stride *= Math.min(1.5, (0.95 * step) / Math.max(way, 1e-6))
    }
    return out
  }

  /** The first collision along a track, or null when all of it is free. */
  private sweep(track: Track, s: Scene, step: number, margin: number): ArmHits | null {
    const all = this.samples(track, step, s.load?.radius ?? 0)
    if (all.some((q) => q.some((v, j) => v < this.model.joints[j].min - 1e-9 || v > this.model.joints[j].max + 1e-9))) {
      return { self: [], floor: [], stand: [], items: [] } // the curve swings past a joint limit
    }
    // Widely spaced poses first: a blocked way shows up sooner.
    for (let stride = 16, before = Infinity; stride >= 1; before = stride, stride /= 4) {
      for (let i = 0; i < all.length; i += stride) {
        if (i % before === 0) continue
        const hits = this.hits(all[i], s, margin)
        if (hits) return hits
      }
    }
    return this.hits(all.at(-1)!, s, margin)
  }

  /** Remembers everything that was in the way, and returns the first of it in words. */
  private note(stage: Stage, hits: ArmHits, items: readonly Item[]): string | null {
    const known = this.blocked.get(stage) ?? new Map()
    const ids = [...new Set([...(hits.load?.items ?? []), ...hits.items.map((i) => i.id)])]
    const add = (text: string | undefined, item: string | null) => {
      if (!text) return
      this.blocked.set(stage, known)
      known.set(text, { count: (known.get(text)?.count ?? 0) + 1, item })
    }
    for (const id of ids) {
      const load = hits.load && { items: hits.load.items.filter((i) => i === id), links: [], stand: false, floor: false }
      add(armPhrases(this.robot, { self: [], floor: [], stand: [], items: hits.items.filter((i) => i.id === id), load }, items)[0], id)
    }
    const [first] = armPhrases(this.robot, hits, items)
    if (!ids.length) add(first, null)
    return first ?? null
  }

  private solve(from: readonly number[], pose: Pose, box: number): number[] | null {
    const r = solveLocal(this.model, from, pose, undefined, 40, box)
    return r.positionError < POSITION_TOLERANCE && r.rotationError < ROTATION_TOLERANCE ? r.q : null
  }

  /** Follows tool poses one after the other without changing posture. Null when one cannot be held. */
  private follow(from: readonly number[], poses: Pose[], box = 0.3): number[][] | null {
    const out = [from as number[]]
    for (const p of poses) {
      const q = this.solve(out.at(-1)!, p, box)
      if (!q) return null
      out.push(q)
    }
    return out
  }

  /** Joint poses straight up from a grip, one every 20 mm. */
  private column(q: number[], pose: Pose, h: number): number[][] | null {
    const n = Math.ceil(h / KNOT - 1e-9)
    return this.follow(q, Array.from({ length: n }, (_, i) => raised(pose, (h * (i + 1)) / n)))
  }

  /** Ways from one pose to another besides the straight one: knots for a smooth curve. */
  private *detours(from: number[], to: number[]): Generator<number[][]> {
    const [a, b] = [toolPose(this.model, from), toolPose(this.model, to)]
    const same = (q: number[]) => q.every((v, j) => Math.abs(v - to[j]) < 0.02)
    const close = (knots: number[][] | null) => {
      // The last knot gives way to the pose that was asked for.
      if (!knots) return null
      return same(knots.at(-1)!) ? [...knots.slice(0, -1), to] : null
    }
    const joined = (knots: number[][] | null) => knots && [...knots, to]
    if (this.via) yield [from, this.unwind(this.via, from), to]
    const n = Math.max(2, Math.ceil(norm(sub(b.pos, a.pos)) / 0.08))
    const line = close(this.follow(from, Array.from({ length: n }, (_, i) => between(a, b, (i + 1) / n)), 0.5))
    if (line) yield line
    // Up, across and down again.
    for (const h of [0.15, 0.3, 0.5]) {
      const top = Math.max(a.pos[2], b.pos[2]) + h
      const up = (p: Pose): Pose => ({ pos: [p.pos[0], p.pos[1], top], quat: p.quat })
      const over = joined(this.follow(from, [up(a), between(up(a), up(b), 0.5), up(b)], 1.6))
      if (over) yield over
    }
    // Around the robot, the short way and the long way, close in and farther out.
    const polar = ({ pos }: Pose) => [Math.atan2(pos[1], pos[0]), Math.hypot(pos[0], pos[1])]
    const [[ta, ra], [tb, rb]] = [polar(a), polar(b)]
    const short = Math.atan2(Math.sin(tb - ta), Math.cos(tb - ta))
    for (const turn of [short, short - this.side(short) * 2 * Math.PI]) {
      for (const [radius, rise] of [[1, 0.25], [0.7, 0.1], [0.7, 0.35], [0.5, 0.35]]) {
        const count = Math.abs(turn) > Math.PI ? 5 : 3
        const poses = Array.from({ length: count }, (_, i): Pose => {
          const t = (i + 1) / (count + 1)
          const r = Math.max(0.3, (ra + (rb - ra) * t) * radius)
          const { quat } = between(a, b, t)
          const at = ta + turn * t
          return { pos: [Math.cos(at) * r, Math.sin(at) * r, Math.max(a.pos[2], b.pos[2]) + rise], quat }
        })
        const ring = joined(this.follow(from, poses, 1.8))
        if (ring) yield ring
      }
    }
    // Through the start pose of the arm, folded and out of the way.
    yield [from, this.unwind(this.model.ready, from), to]
  }

  /** The track of a free way between two poses. Also says what was in the direct way. */
  route(from: number[], to: number[], s: Scene, stage: Stage, items: readonly Item[], around: boolean): { track: Track } | { why: string | null } {
    let first: string | null = null
    const attempt = (knots: number[][]): Track | null => {
      if (this.left <= 0) return null
      const track = makeTrack(this.model, knots, this.far)
      const hits = this.sweep(track, s, CHECK_STEP, CLEARANCE)
      if (!hits) return track
      first ??= this.note(stage, hits, items)
      return null
    }
    if (!around) {
      const track = attempt([from, to])
      if (track) return { track }
      // Straight in the joints can dip on its way down. Staying high and coming down at the end often helps.
      const [a, b] = [toolPose(this.model, from), toolPose(this.model, to)]
      const top = Math.max(a.pos[2], b.pos[2])
      const [low, pose] = a.pos[2] < b.pos[2] ? [from, a] : [to, b]
      const rise = top - pose.pos[2]
      for (const share of rise > KNOT ? [1, 0.6, 0.3] : []) {
        const above = this.follow(low, [0.5, 1].map((t) => raised(pose, rise * share * t)), 0.8)?.at(-1)
        if (!above) continue
        // Cutting the corner is quicker than going all the way to the point above.
        for (const cut of [0.55, 0.8, 1]) {
          const other = low === to ? from : to
          const track = attempt([from, other.map((v, j) => v + (above[j] - v) * cut), to])
          if (track) return { track }
        }
      }
      return { why: first }
    }
    for (const knots of this.detours(from, to)) {
      const track = attempt(knots)
      if (track) return { track }
    }
    return { why: first }
  }

  /** The way down to a grip and the way up from it, for one height. */
  private vertical(q: number[], pose: Pose, h: number, down: Scene, up: Scene, stage: Stage, items: readonly Item[]) {
    const knots = this.column(q, pose, h)
    if (!knots) return null
    const tracks = [
      { track: makeTrack(this.model, [...knots].reverse(), this.near), s: down },
      { track: makeTrack(this.model, knots, this.near), s: up },
    ]
    for (const { track, s } of tracks) {
      const hits = this.sweep(track, s, NEAR_STEP, 0)
      if (hits) {
        this.note(stage, hits, items)
        return null
      }
    }
    return { top: knots.at(-1)!, down: tracks[0].track, up: tracks[1].track }
  }

  /**
   * Plans one part from where the arm is. When no way is free, it looks for the one thing that
   * makes the difference: without it there would be a way.
   */
  move(from: number[], startGrip: number, move: Move, index: number, world: readonly Item[]): MovePlan | Failure {
    const result = this.attempt(from, startGrip, move, index, world)
    if (result.ok || result.cause !== 'way') return result
    const stage = STAGES.findLast((s) => this.blocked.has(s))
    const seen = stage ? [...this.blocked.get(stage)!].sort((a, b) => b[1].count - a[1].count) : []
    const suspects = [...new Set(seen.flatMap(([, { item }]) => item ?? []))].slice(0, 5)
    const guilty = suspects.length < 2 ? undefined : suspects.find((id) => this.attempt(from, startGrip, move, index, world, id).ok)
    const [text, { item }] = seen.find(([, v]) => v.item === guilty) ?? seen[0] ?? ['', { item: null }]
    if (!text) return result
    return { ...result, blocker: item, why: `${WHERE[stage!]}, ${text}. Higher lifts and other ways round did not help.` }
  }

  private attempt(from: number[], startGrip: number, move: Move, index: number, world: readonly Item[], ignore?: string): MovePlan | Failure {
    this.left = ignore ? BUDGET / 3 : BUDGET
    this.blocked = new Map()
    const { robot, model, place, hand } = this
    const fail = (cause: Cause, why: string, more: Partial<Failure> = {}): Failure => ({ ok: false, cause, move: index, why, blocker: null, ...more })
    const part = world.find((i) => i.id === move.part)!
    const to = world.find((i) => i.id === move.to)!
    const name = itemName(part)

    // The same two checks as everywhere else in the app: load and gripper, then reach.
    const check = checkPart(part, robot, true, hand)
    if (!check.ok) return fail('load', `${name}: ${check.problems[0].text}.`.replace('..', '.'))
    const [rider] = ridersOf(part.id, world)
    if (rider) return fail('covered', `${itemName(world.find((i) => i.id === rider)!)} stands on ${name}, so the arm cannot take it yet.`, { blocker: rider })
    const goal = placedPart(part, to, move.x, move.y, move.turn)
    const others = world.filter((i) => i.id !== part.id)
    const taken = others.find((o) => o.id !== to.id && itemsOverlap(goal, o))
    if (taken) return fail('taken', `${itemName(taken)} already stands where ${name} should go.`, { blocker: taken.id })
    for (const [end, at, where] of [['part', part, name], ['spot', goal, `the spot on ${itemName(to)}`]] as const) {
      const reach = reachPart(robot, at, place, others, hand)
      if (reach.ok) continue
      const why = reach.short
        ? `The arm cannot reach ${where}. It is about ${reach.short} mm short.`
        : `The arm reaches ${where} only with the gripper tilted by ${reach.tilt}°.`
      return fail('reach', why, { end })
    }

    const [around, all] = [others, world].map((list) => obstacles(place, list.filter((i) => i.id !== ignore)))
    const [pickPoses, dropPoses] = [gripPoses(part, place, hand), gripPoses(goal, place, hand)]
    const sides = gripSides(part, hand)
    const width = (k: number) => part.size[sides[k >> 1]]
    const shape = loadCorners(part.size)
    const radius = Math.max(...shape.map(norm))

    /** Everything about one way of holding the part. */
    const holds = pickPoses.map((pose, k) => {
      const inBase: Pose = {
        pos: [...toItem(place, part.x, part.y), part.z - STAND_HEIGHT],
        quat: quatFromAxisAngle([0, 0, 1], toRad(part.turn - place.turn)),
      }
      const back = quatConj(pose.quat)
      const load = { corners: shape, pos: rotate(back, sub(inBase.pos, pose.pos)), quat: quatMul(back, inBase.quat), radius }
      const grip = hand ? 1 : gripAngle(width(k))
      const open: Scene = { world: around, grip: 0, load: null }
      const full: Scene = { world: around, grip, load }
      return { load, grip, open, full }
    })
    const cost = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((v, j) => Math.abs(v - b[j]) / this.far.speed[j]))
    const back = (q: readonly number[]) => (this.homeward ? cost(q, this.homeward) : 0)
    /** Prefers postures like the start pose. The first and last joint only turn the arm and the gripper. */
    const odd = (q: readonly number[]) =>
      Math.max(...q.map((v, j) => (j === 0 || j === q.length - 1 ? 0 : Math.abs(v - model.ready[j]) / this.far.speed[j])))
    /** True when the fingers can open and close here. Notes what they touch when they cannot. */
    const works = (q: number[], k: number, stage: Stage) => {
      const { open, full, grip } = holds[k]
      const hits = this.hits(q, open, 0) ?? this.hits(q, full, 0) ?? this.hits(q, open, 0, grip / 2)
      if (hits) this.note(stage, hits, world)
      return !hits
    }
    const distinct = (list: number[][]) => list.filter((q, i) => list.findIndex((o) => cost(o, q) < 0.01) === i)
    /** Postures for each way of holding. The second way round is the first one with the hand turned by half a turn. */
    const postures = (poses: Pose[], near: readonly number[]) => {
      const out: number[][][] = []
      for (const [k, pose] of poses.entries()) {
        const turned = (k % 2 ? out[k - 1] : []).flatMap((q) => {
          const { min, max } = model.joints.at(-1)!
          return [q.at(-1)! + Math.PI, q.at(-1)! - Math.PI].filter((v) => v >= min && v <= max).map((v) => [...q.slice(0, -1), v])
        })
        out.push(distinct((turned.length ? turned : this.inOrder(solvePostures(model, near, pose, SEEDS))).map((q) => this.unwind(q, near))))
      }
      return out
    }
    const starts = postures(pickPoses, from).map((list, k) =>
      list
        .filter((q) => works(q, k, 'pick'))
        .sort((a, b) => (this.steady ? this.order(cost(from, a) + odd(a), cost(from, b) + odd(b)) : cost(from, a) + odd(a) - cost(from, b) - odd(b)))
        .slice(0, 5),
    )
    const ends = starts.some((l) => l.length) ? postures(dropPoses, starts.find((l) => l.length)![0]) : []
    const pairs = starts.flatMap((list, k) => {
      const known = ends[k] ?? []
      return list.flatMap((a) => {
        const own = this.solve(a, dropPoses[k], Infinity)
        const near = [...(own ? [own] : []), ...known].flatMap((q) => {
          const direct = this.unwind(q, a)
          // An arm that can turn far enough may also go round the other way.
          const { min, max } = model.joints[0]
          const other = direct[0] - this.side(direct[0] - a[0]) * 2 * Math.PI
          return other >= min && other <= max ? [direct, [other, ...direct.slice(1)]] : [direct]
        })
        return distinct(near).map((b) => ({ k, a, b, least: cost(from, a) + cost(a, b) + back(b), cost: cost(from, a) + cost(a, b) + back(b) + odd(a) + odd(b) }))
      })
    })
    pairs.sort((x, y) => this.order(x.cost, y.cost))

    const memo = new Map<string, unknown>()
    const once = <T,>(key: unknown[], make: () => T): T => {
      const id = key.map((v) => (Array.isArray(v) ? v.map((n: number) => n.toFixed(4)).join() : v)).join('|')
      if (!memo.has(id)) memo.set(id, make())
      return memo.get(id) as T
    }
    /** The direct way, or one of the others when that is asked for and needed. */
    const way = (name: string, from: number[], to: number[], s: Scene, stage: Stage, detour: boolean) => {
      const direct = once([name, from, to], () => this.route(from, to, s, stage, world, false))
      if ('track' in direct) return { track: direct.track, detour: false }
      if (!detour) return direct
      const other = once([name, 'around', from, to], () => this.route(from, to, s, stage, world, true))
      return 'track' in other ? { track: other.track, detour: true } : { why: direct.why ?? other.why }
    }
    let tried = 0
    /** Ends that did not work at any height, whatever they were paired with. */
    const useless = new Set<number[]>()
    const found: { plan: MovePlan; seconds: number; travel: number }[] = []
    const quickest = () => found.reduce((best, f) => (this.order(f.seconds, best.seconds) < 0 ? f : best)).plan
    next: for (const { k, a, b, least } of pairs) {
      if (tried >= MAX_PAIRS || this.left <= 0) break
      // Even at full speed all the way, this one would not be quicker.
      if (found.some((f) => least >= f.travel)) continue
      if (useless.has(a)) continue
      const { load, grip, open, full } = holds[k]
      if (!once(['drop', k, b], () => works(b, k, 'drop'))) continue
      tried++
      const hindered: string[] = []
      let [arrives, lands] = [false, false]
      for (const detour of [false, true]) {
        for (const h of LIFTS) {
          const pick = once(['up', k, h, a], () => this.vertical(a, pickPoses[k], h, open, full, 'pick', world))
          const drop = once(['down', k, h, b], () => this.vertical(b, dropPoses[k], h, full, open, 'drop', world))
          if (drop) lands = true
          if (!pick || !drop) continue
          const inn = way('in', from, pick.top, { world: all, grip: 0, load: null }, 'approach', detour)
          if ('why' in inn) {
            if (inn.why) hindered.push(inn.why)
            continue
          }
          arrives = true
          const over = way(`over ${k}`, pick.top, drop.top, full, 'carry', detour)
          if ('why' in over) {
            if (over.why) hindered.push(over.why)
            continue
          }
          const why = hindered[0]
          const how = [h > LIFTS[0] ? `lifts the part ${Math.round(h * 1000)} mm` : '', inn.detour || over.detour ? 'takes a way round' : '']
          const note = why && how.some(Boolean) ? `It ${how.filter(Boolean).join(' and ')}, because on the direct way ${why}.` : undefined
          const plan: MovePlan = {
            ok: true,
            end: drop.top,
            load: { id: part.id, pos: load.pos, quat: load.quat },
            legs: {
              approach: [...(startGrip > 0 ? [fingers(startGrip, 0, hand)] : []), go(inn.track, 0), go(pick.down, 0)],
              grip: [fingers(0, grip, hand)],
              lift: [go(pick.up, grip)],
              move: [go(over.track, grip)],
              place: [go(drop.down, grip)],
              release: [fingers(grip, 0, hand)],
              retreat: [go(drop.up, 0)],
            },
            note,
          }
          found.push({ plan, travel: inn.track.seconds + over.track.seconds + back(b), seconds: Object.values(plan.legs).flat().reduce((sum, l) => sum + l.seconds, back(b)) })
          if (found.length >= this.choices) return quickest()
          continue next
        }
      }
      if (!arrives && lands) useless.add(a)
    }
    if (found.length) return quickest()
    return fail('way', `No free way was found for ${name}.`)
  }

  /** Back to the start at the end, if there is a free way. Unless it has to be `exact`, full turns of a joint may stay in. */
  home(from: number[], to: number[], world: readonly Item[], exact = false): Track | null {
    this.left = BUDGET
    const scene: Scene = { world: obstacles(this.place, world), grip: 0, load: null }
    for (const around of [false, true]) {
      const r = this.route(from, exact ? to : this.unwind(to, from), scene, 'approach', world, around)
      if ('track' in r) return r.track
    }
    return null
  }

  path(legs: Leg[]): Vec3[] {
    const points = legs.flatMap(({ track }) => {
      if (!track) return []
      const n = Math.max(2, Math.ceil(track.seconds * 16))
      return Array.from({ length: n + 1 }, (_, i) => toolPose(this.model, trackAt(track, (track.seconds * i) / n)).pos)
    })
    return points.map((p): Vec3 => [...toCell(this.place, p[0], p[1]), p[2] + STAND_HEIGHT])
  }
}

export const go = (track: Track, grip: number): Leg => ({ seconds: track.seconds, track, grip: [grip, grip] })
export const fingers = (from: number, to: number, hand?: Hand): Leg => ({
  seconds: hand ? (to > from ? vacuumSpecs.grip : vacuumSpecs.release).value : Math.abs(fingerGap(from) - fingerGap(to)) / ASSUMED.fingers + ASSUMED.settle,
  track: null,
  grip: [from, to],
})

export interface MovePlan {
  ok: true
  /** Where the arm is afterwards. */
  end: number[]
  load: Plan['loads'][number]
  legs: Record<Exclude<StepKind, 'return' | 'wait'>, Leg[]>
  note?: string
}

/** Moves planned before, so that a change at the end of a long task does not plan all of it again. */
const kept = new Map<string, MovePlan | Failure>()
const KEEP = 400
/** Plans one move, or takes it from the last time nothing about it was different. */
export function planMove(planner: Planner, q: number[], grip: number, move: Move, index: number, world: readonly Item[]): MovePlan | Failure {
  const { part, to, x, y, turn } = move
  const key = JSON.stringify([planner.robot, planner.place, planner.pace, planner.via, planner.choices, planner.homeward, q, grip, world, part, to, x, y, turn, index, ...(planner.hand ? [planner.hand] : [])])
  const found = kept.get(key) ?? planner.move(q, grip, move, index, world)
  if (kept.size >= KEEP) kept.delete(kept.keys().next().value!)
  kept.set(key, found)
  return found
}

/** What is wrong with the pose the arm starts in, or null. */
export function badStart({ robot, joints, closed, place, hand }: PlanInput, items: readonly Item[]): Failure | null {
  const world = obstacles(place, items)
  for (const grip of closed ? [GRIPPER_CLOSED, 0] : [0]) {
    const hits = poseHits(robot, joints, grip, world, null, CLEARANCE, hand)
    if (isFree(hits)) continue
    const why = `Where the arm starts, ${armPhrases(robot, hits, items)[0]} or comes too close to it.`
    return { ok: false, cause: 'start', move: 0, why, blocker: null }
  }
  return null
}

/** Plans the whole task. `progress` hears how many moves are done. */
export function planJob(input: PlanInput, progress?: (done: number) => void): PlanResult {
  const { robot, gripper, closed, joints, place, items, hand } = input
  const moves = validMoves(input.moves, items)
  const fail = (cause: Cause, why: string): Failure => ({ ok: false, cause, move: 0, why, blocker: null })
  if (!moves.length) return fail('empty', 'The task has no parts yet.')
  if (!gripper) return fail('no-gripper', 'The arm has no gripper to pick parts with.')
  const planner = new Planner(robot, place, SPEED, hand)
  planner.steady ||= humanoidOf(items) !== undefined
  const bad = badStart(input, items)
  if (bad) return bad

  const plan: Plan = { robot, ...(hand && { hand }), place, steps: [], seconds: 0, worlds: [items], loads: [], begin: { joints, grip: closed ? GRIPPER_CLOSED : 0 } }
  const push = (move: number, kind: StepKind, legs: Leg[], note?: string) => {
    const seconds = legs.reduce((sum, l) => sum + l.seconds, 0)
    plan.steps.push({ move, kind, start: plan.seconds, seconds, legs, note, path: planner.path(legs) })
    plan.seconds += seconds
  }
  let q = joints
  for (const [i, move] of moves.entries()) {
    const now = plan.worlds[i]
    const grip = i === 0 && closed ? GRIPPER_CLOSED : 0
    const found = planMove(planner, q, grip, move, i, now)
    if (!found.ok) return found
    for (const [kind, legs] of Object.entries(found.legs) as [StepKind, Leg[]][]) push(i, kind, legs, kind === 'move' ? found.note : undefined)
    plan.loads.push(found.load)
    plan.worlds.push(itemsAfter(now, [move]))
    q = found.end
    progress?.(i + 1)
  }
  const back = planner.home(q, joints, plan.worlds.at(-1)!)
  if (back) push(moves.length, 'return', [go(back, 0), ...(closed ? [fingers(0, GRIPPER_CLOSED)] : [])])
  return { ok: true, plan }
}

export interface Frame {
  step: number
  joints: number[]
  grip: number
  /** The items that stand still, and the part in the gripper with its pose in the cell frame. */
  items: Item[]
  held: { id: string; pos: Vec3; quat: Quat } | null
  /** The humanoid, and the box in its hands. */
  walker?: Walking
  carried?: { id: string; pos: Vec3; quat: Quat } | null
}

export const stretchAt = (trip: Trip, time: number): Stretch =>
  trip.stretches.findLast((s) => s.start <= time + 1e-9) ?? trip.stretches[0]
/** Where the mobile robot is at a moment of the plan. */
export function tripAt(trip: Trip, time: number): Pose2 {
  const s = stretchAt(trip, time)
  return s.poses ? poseAt({ poses: s.poses, dt: s.dt! }, time - s.start) : s.at
}

/** Everything about one moment of a plan. */
export function frameAt(plan: Plan, time: number): Frame {
  const t = clamp(time, 0, plan.seconds)
  const frame = armFrameAt(plan, t)
  return plan.walker ? withWalker(plan, frame, t) : frame
}
/** The same for the arm and the mobile robot alone. */
export function armFrameAt(plan: Plan, t: number): Frame {
  const step = Math.max(0, plan.steps.findLastIndex((s) => s.start <= t + 1e-9))
  const { kind, legs, move, start } = plan.steps[step]
  let left = t - start
  let at = 0
  while (at < legs.length - 1 && left > legs[at].seconds) left -= legs[at++].seconds
  const leg = legs[at]
  const share = clamp(left / leg.seconds, 0, 1)
  // While the fingers work the arm stands where its last movement ended.
  let still: Track | null = null
  for (let s = step; s >= 0 && !leg.track && !still; s--) {
    const before = s === step ? legs.slice(0, at) : plan.steps[s].legs
    still = before.findLast((l) => l.track)?.track ?? null
  }
  const joints = leg.track ? trackAt(leg.track, left) : still ? trackAt(still, Infinity) : plan.begin.joints
  const grip = leg.grip[0] + (leg.grip[1] - leg.grip[0]) * share
  const put = kind === 'release' || kind === 'retreat'
  const world = plan.worlds[Math.min(put ? move + 1 : move, plan.worlds.length - 1)]
  // What stands on the mobile robot moves with it.
  const items = plan.mir ? carry(world, plan.mir.id, tripAt(plan.mir, t)) : world
  if (kind !== 'lift' && kind !== 'move' && kind !== 'place') return { step, joints, grip, items, held: null }
  const load = plan.loads[move]
  const tool = toolPose(armModel(plan.robot, true, plan.hand), joints)
  const pos = add(tool.pos, rotate(tool.quat, load.pos))
  return {
    step,
    joints,
    grip,
    items,
    held: {
      id: load.id,
      pos: [...toCell(plan.place, pos[0], pos[1]), pos[2] + STAND_HEIGHT],
      quat: quatMul(quatFromAxisAngle([0, 0, 1], toRad(plan.place.turn)), quatMul(tool.quat, load.quat)),
    },
  }
}
