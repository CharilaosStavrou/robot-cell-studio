/**
 * One plan for the arm and the mobile robot together. The arm works on the mobile robot only
 * while it stands at the station of that move: the arm waits until it has arrived, and it
 * waits until the arm is done. In between both may move at the same time. Then the two are
 * checked against each other moment by moment, and one waits when they would come too close.
 */
import { solid } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import { toolPose } from '../kinematics/fk.ts'
import { add, rotate } from '../kinematics/math.ts'
import { GRIPPER_CLOSED, armModel } from '../robots/models.ts'
import { ROBOT, loadCorners, obstacles, poseHits } from './check.ts'
import { bumpOn, motionsBetween, poseAt } from './drive.ts'
import type { Motion, Tight } from './drive.ts'
import { isMarker, markersOf } from './dock.ts'
import { humanoidOf, itemName } from './items.ts'
import type { Item } from './items.ts'
import { itemsAfter, validMoves } from './job.ts'
import type { StepKind } from './job.ts'
import { Planner, badStart, fingers, frameAt, go, planJob, planMove } from './planner.ts'
import type { Cause, Failure, Leg, MovePlan, Plan, PlanInput, PlanResult, Stretch } from './planner.ts'
import { ridersOf } from './place.ts'
import { carry, checkTop, linkMoves, mirOf, nodesOf, pointName, stopWords } from './route.ts'
import type { Link, Point, Pose2 } from './route.ts'
import { SPEED } from './swing.ts'
import { nameIn } from './words.ts'

export const drives = ({ items, route }: Pick<PlanInput, 'items' | 'route'>) => Boolean(route?.points.length && mirOf(items))

/** Is there anything to plan: parts for the arm, or a path to drive? */
export const hasWork = (input: Pick<PlanInput, 'items' | 'moves' | 'route'>) => input.moves.length > 0 || drives(input)

/** Plans whatever there is to plan: the arm alone, or both robots. */
export const planTask = (input: PlanInput, progress?: (done: number) => void): PlanResult =>
  drives(input) ? planShift(input, progress) : planJob(input, progress)

/** Distance kept between the arm and the moving robot, and how far they may move between two checks. */
const APART = 0.03
const BETWEEN = 0.05

/** The way to the next station where the arm works, with every stop before it. */
export interface Run {
  stretches: Stretch[]
  seconds: number
  end: Pose2
  to: number
}

export class Stuck extends Error {
  readonly failure: Failure
  constructor(cause: Cause, why: string, more: Partial<Failure> = {}) {
    super(why)
    this.failure = { ok: false, cause, move: -1, why, blocker: null, ...more }
  }
}

/** Plans one stretch of the path. Corners become turns on the spot when a curve does not fit. */
export function driveTo(nodes: Point[], from: number, to: number, pose: Pose2, mir: Item, items: readonly Item[], input: Pick<PlanInput, 'place'> & { markers?: readonly Item[] }, seen: (t: Tight) => void): Run {
  const [tight, long] = [new Set<number>(), new Set<number>()]
  let motions: Motion[] = []
  let ends: number[] = []
  for (;;) {
    ;({ motions, ends } = motionsBetween(nodes, from, to, pose.turn, { tight, long }))
    const found = motions.map((m) => bumpOn(m, mir, items, input.place, input.markers))
    const at = found.findIndex((f) => f.bump)
    if (at < 0) {
      found.forEach((f) => f.tight && seen(f.tight))
      break
    }
    const { id, load, corner, after, pose: bump } = found[at].bump!
    if (corner !== null && !tight.has(corner)) {
      tight.add(corner)
      continue
    }
    const spinning = motions[at].kind === 'turn'
    if (spinning && !long.has(after)) {
      long.add(after)
      continue
    }
    const what = `${load ? 'the load on the MiR250' : 'the MiR250'} would run into ${nameIn(items, id)}`
    const where = spinning ? `There is no room to turn at ${pointName(after)}:` : `Between ${pointName(after)} and ${pointName(after + 1)},`
    throw new Stuck('drive', `${where} ${what}.`, { blocker: id === ROBOT || isMarker(id) ? null : id, after, bump, world: items as Item[] })
  }
  const stretches: Stretch[] = []
  let time = 0
  let end = pose
  const put = (s: Omit<Stretch, 'start'>) => {
    stretches.push({ ...s, start: time })
    time += s.seconds
  }
  motions.forEach((m, i) => {
    put({ kind: m.kind, seconds: m.seconds, node: m.after[0], poses: m.poses, dt: m.dt, at: m.poses.at(-1)! })
    end = m.poses.at(-1)!
    const node = ends[i]
    const { stop } = nodes[node]
    // A stop on the way, where the arm has nothing to do.
    if (m.kind === 'drive' && node !== to && stop?.seconds) put({ kind: stop.kind === 'wait' ? 'wait' : 'hand', seconds: stop.seconds, node, at: end })
  })
  return { stretches, seconds: time, end, to }
}

function planShift(input: PlanInput, progress?: (done: number) => void): PlanResult {
  try {
    return { ok: true, plan: shift(input, progress) }
  } catch (e) {
    if (e instanceof Stuck) return e.failure
    throw e
  }
}

function shift(task: PlanInput, progress?: (done: number) => void): Plan {
  const { robot, place, joints, closed, gripper, hand } = task
  const mir = mirOf(task.items)!
  const nodes = nodesOf(mir, task.route!)
  const input = { ...task, markers: markersOf(nodes, mir, task.items) }
  const moves = validMoves(input.moves, input.items)
  const links = linkMoves(input.items, moves, input.route!)
  const planner = new Planner(robot, place, SPEED, hand)
  planner.steady ||= humanoidOf(input.items) !== undefined
  const name = (i: number) => itemName(input.items.find((o) => o.id === moves[i].part)!)

  // What can be said without planning any movement comes first, so that it is said at once.
  if (moves.length && !gripper) throw new Stuck('no-gripper', 'The arm has no gripper to pick parts with.', { move: 0 })
  links.forEach(({ uses, at }, i) => {
    if (uses && at < 0) {
      const { label } = stopWords[uses]
      const late = nodes.some((n) => n.stop?.kind === uses)
      const what = uses === 'load' ? `${name(i)} goes onto the MiR250` : `${name(i)} is taken from the MiR250`
      throw new Stuck('station', late ? `${what}, but the "${label}" station comes too early on the path.` : `${what}, but the path has no "${label}" station yet.`, { move: i })
    }
    const before = Math.max(-1, ...links.slice(0, i).map((l) => l.at))
    if (at >= 0 && at < before) {
      throw new Stuck('order', `${name(i)} belongs to ${pointName(at)}, but by then the MiR250 has already driven on to ${pointName(before)}.`, { move: i })
    }
  })
  let tight: Tight | null = null
  const seen = (t: Tight) => {
    if (!tight || t.gap < tight.gap) tight = t
  }
  const topped = (items: readonly Item[], move: number) => {
    const top = checkTop(items, items.find((i) => i.id === mir.id)!)
    if (!top.ok) throw new Stuck('top', top.text, { move, blocker: top.part ?? null, world: items as Item[] })
  }
  topped(input.items, -1)
  const start: Pose2 = { x: mir.x, y: mir.y, turn: mir.turn }
  driveTo(nodes, 0, nodes.length - 1, start, mir, input.items, input, seen)
  if (moves.length) {
    const bad = badStart(input, input.items)
    if (bad) throw new Stuck('start', bad.why, { move: 0 })
  }

  const rest = closed ? GRIPPER_CLOSED : 0
  const plan: Plan = { robot, ...(hand && { hand }), place, steps: [], seconds: 0, worlds: [], loads: [], begin: { joints, grip: rest } }
  /** The moment the arm is free again, and its pose then. */
  let armTime = 0
  let q = joints
  let world = input.items
  // The mobile robot: where it is or will be, since when, and what it does next.
  let at = 0
  let pose = start
  let arrived = 0
  let free = 0
  let run: Run | null = null
  const trip: Stretch[] = []
  /** The last stretch of driving, while the arm may still be working at the same time. */
  let going: { run: Run; from: number; parked: Pose2 } | null = null

  const push = (move: number, kind: StepKind, legs: Leg[], note?: string) => {
    const seconds = legs.reduce((sum, l) => sum + l.seconds, 0)
    plan.steps.push({ move, kind, start: armTime, seconds, legs, note, path: planner.path(legs) })
    armTime += seconds
    plan.seconds = armTime
  }
  const wait = (move: number, until: number) => {
    if (until > armTime + 1e-6) push(move, 'wait', [{ seconds: until - armTime, track: null, grip: Array(2).fill(plan.steps.at(-1)?.legs.at(-1)?.grip[1] ?? rest) as [number, number] }])
  }
  const pushMove = (i: number, found: MovePlan) => {
    for (const [kind, legs] of Object.entries(found.legs) as [StepKind, Leg[]][]) push(i, kind, legs, kind === 'move' ? found.note : undefined)
  }
  const nextRun = (i: number): Run | null => {
    const to = links.slice(i).find((l) => l.at >= 0)?.at ?? nodes.length - 1
    return to === at ? null : driveTo(nodes, at, to, pose, world.find((o) => o.id === mir.id)!, world, input, seen)
  }

  /** The first moment the arm, or what it holds, comes too close to the mobile robot on a run. */
  const clash = (r: Run, from: number, parked: Pose2, since = from): string | null => {
    const until = from + r.seconds
    const parts = carry(world, mir.id, parked)
    const riders = ridersOf(mir.id, parts)
    const mine = parts.filter((o) => o.id === mir.id || riders.has(o.id))
    const reach = armModel(robot, gripper, hand).reach.radius + 1
    let t = since
    while (t <= until + 1e-9) {
      const here = runAt(r, t - from)
      const away = Math.hypot(here.x - place.x, here.y - place.y) - reach
      if (away > 0) {
        t += Math.max(0.05, away / 2.1)
        continue
      }
      const { joints: j, grip, load } = armAt(plan, t, moves.length > 0)
      const hits = poseHits(robot, j, gripper ? grip : null, obstacles(place, carry(mine, mir.id, here)), load, APART, hand)
      const hit = hits.items[0]?.id ?? hits.load?.items[0]
      if (hit) return hit
      const soon = runAt(r, t + 0.02 - from)
      const pace = Math.hypot(soon.x - here.x, soon.y - here.y) / 0.02 + (Math.abs(soon.turn - here.turn) * 0.009) / 0.02 + (t < armTime ? 1 : 0)
      t += Math.min(0.1, Math.max(0.01, BETWEEN / Math.max(pace, 0.01)))
    }
    return null
  }
  /** Lets the mobile robot leave at the first of these moments when the arm is out of its way. */
  const leave = (times: number[]): boolean => {
    if (!run) return true
    for (const time of times) {
      if (time < free - 1e-9 || clash(run, time, pose)) continue
      stand(time)
      for (const s of run.stretches) trip.push({ ...s, start: s.start + time })
      going = { run, from: time, parked: pose }
      arrived = free = time + run.seconds
      ;({ end: pose, to: at } = run)
      world = carry(world, mir.id, pose)
      run = null
      return true
    }
    return false
  }
  /** The time at a station until it may go, told apart by what the arm does meanwhile. */
  const stand = (until: number) => {
    if (until <= arrived + 1e-6) return
    const own = plan.steps.filter((s) => {
      const link: Link | undefined = links[s.move]
      if (!link?.uses || link.at !== at) return false
      return link.uses === 'load' ? ['place', 'release', 'retreat'].includes(s.kind) : ['approach', 'grip', 'lift'].includes(s.kind)
    })
    let t = arrived
    const put = (kind: Stretch['kind'], to: number) => {
      const last = trip.at(-1)
      if (to <= t + 1e-6) return
      if (last?.kind === kind && !last.poses && last.node === at) last.seconds += to - t
      else trip.push({ kind, start: t, seconds: to - t, node: at, at: pose })
      t = to
    }
    for (const s of own) {
      put('wait', Math.min(until, s.start))
      put('served', Math.min(until, s.start + s.seconds))
    }
    put('wait', until)
  }
  /** Plans something for the arm while the mobile robot may still be on its way. */
  const alongside = (move: number, act: () => void) => {
    const kept = [plan.steps.length, armTime] as const
    act()
    if (!going || arrived <= kept[1]) return
    if (!clash(going.run, going.from, going.parked, kept[1])) return
    // Too close to each other: the arm waits until it has passed.
    plan.steps.length = kept[0]
    armTime = plan.seconds = kept[1]
    wait(move, arrived)
    act()
  }
  /** Would the mobile robot touch a part that is put down while it is under way? */
  const inPath = ({ run: r, parked }: { run: Run; parked: Pose2 }, part: Item) => {
    const parts = carry(world, mir.id, parked)
    const riders = ridersOf(mir.id, parts)
    const mine = [...parts.filter((o) => o.id === mir.id || (riders.has(o.id) && o.id !== part.id)), part]
    return r.stretches.some((s) => s.poses && bumpOn({ ...s, kind: 'drive', dt: s.dt!, poses: s.poses, after: [], corner: [] }, mir, mine, place).bump?.id === part.id)
  }
  const ends = (from: number) => plan.steps.slice(from).map((s) => s.start + s.seconds)
  const inTheWay = () => {
    const id = clash(run!, free, pose)
    const what = id && id !== mir.id ? `${nameIn(world, id)} on the MiR250` : 'the MiR250'
    throw new Stuck('drive', `The arm is in the way after ${pointName(at)}: ${what} would run into it, even with the arm back in its start pose.`, { after: at, world })
  }

  const fetch = (i: number): MovePlan => {
    const grip = plan.steps.length ? 0 : rest
    const found = planMove(planner, q, grip, moves[i], i, world)
    if (!found.ok) throw new Stuck(found.cause, found.why, { ...found, world })
    return found
  }
  const goHome = (move: number): boolean => {
    const back = planner.home(q, joints, world)
    if (!back) return false
    alongside(move, () => push(move, 'return', [go(back, 0), ...(closed && move === moves.length ? [fingers(0, GRIPPER_CLOSED)] : [])]))
    q = back.q.at(-1)! // which may be a full turn of a joint away from where it began
    return true
  }

  run = nextRun(0)
  leave([0])
  for (const [i, move] of moves.entries()) {
    const link = links[i]
    if (link.at >= 0) {
      if (run) {
        // It has to leave first, and the arm is still where it would touch it.
        const from = plan.steps.length
        if (!goHome(i) || !leave([...ends(from)])) inTheWay()
      }
      wait(i, arrived)
      const found = fetch(i)
      plan.worlds.push(world)
      pushMove(i, found)
      plan.loads.push(found.load)
      q = found.end
      world = itemsAfter(world, [move])
      topped(world, i)
      const stays = links.slice(i + 1).find((l) => l.at >= 0)?.at === at
      if (!stays) {
        const { stop } = nodes[at]
        free = Math.max(armTime, stop?.kind === 'wait' ? arrived + stop.seconds : 0)
        run = nextRun(i + 1)
        if (run) leave([free])
        else stand(free)
      }
    } else {
      const held = run
      const from = plan.steps.length
      const found = fetch(i)
      plan.worlds.push(world)
      plan.loads.push(found.load)
      if (going && arrived > armTime && inPath(going, itemsAfter(world, [move]).find((o) => o.id === move.part)!)) wait(i, arrived)
      alongside(i, () => pushMove(i, found))
      q = found.end
      // It may leave as soon as the arm has made room.
      if (held) leave(ends(from))
      world = itemsAfter(world, [move])
      if (run) run = nextRun(i + 1)
    }
    progress?.(i + 1)
  }
  plan.worlds.push(world)
  if (moves.length) {
    const from = plan.steps.length
    const home = goHome(moves.length)
    if (run && (!home || !leave(ends(from)))) inTheWay()
    plan.worlds[moves.length] = world
  }
  // A stop at the very end, where nobody works.
  const { stop } = nodes[at]
  if (stop?.seconds && !links.some((l) => l.at === at)) {
    trip.push({ kind: stop.kind === 'wait' ? 'wait' : 'hand', start: arrived, seconds: stop.seconds, node: at, at: pose })
    arrived += stop.seconds
  }
  if (!moves.length) push(0, 'wait', [{ seconds: arrived, track: null, grip: [rest, rest] }])
  plan.seconds = Math.max(armTime, arrived, free)
  const sum = (list: { seconds: number }[]) => list.reduce((a, s) => a + s.seconds, 0)
  plan.mir = {
    id: mir.id,
    stretches: trip.length ? trip : [{ kind: 'wait', start: 0, seconds: 0, node: 0, at: start }],
    tight,
    waits: { arm: moves.length ? sum(plan.steps.filter((s) => s.kind === 'wait')) : 0, mir: sum(trip.filter((s) => s.kind === 'wait')) },
  }
  return plan
}

export function runAt(run: Run, time: number): Pose2 {
  const s = run.stretches.findLast((o) => o.start <= time + 1e-9) ?? run.stretches[0]
  return s.poses ? poseAt({ poses: s.poses, dt: s.dt! }, time - s.start) : s.at
}

/** The arm at a moment, with what it holds as one solid in its base frame. */
export function armAt(plan: Plan, time: number, works = true): { joints: number[]; grip: number; load: Solid | null } {
  if (!works || !plan.steps.length) return { ...plan.begin, load: null }
  const { step, joints, grip, held } = frameAt(plan, time)
  if (!held) return { joints, grip, load: null }
  const { pos, quat } = plan.loads[plan.steps[step].move]
  const tool = toolPose(armModel(plan.robot, true, plan.hand), joints)
  const { size } = plan.worlds.at(-1)!.find((i) => i.id === held.id)!
  return { joints, grip, load: solid(loadCorners(size).map((c) => add(tool.pos, rotate(tool.quat, add(pos, rotate(quat, c)))))) }
}
