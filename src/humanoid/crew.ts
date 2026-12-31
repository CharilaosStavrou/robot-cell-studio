/**
 * One plan for the arm and the humanoid together, with the mobile robot when it drives.
 *
 * The moves are planned in the order of the list. Each robot does its own ones one after the
 * other. When a move needs something that the other robot has not finished, it waits for that.
 * Otherwise both work at the same time. Then the two are looked at together, moment by moment,
 * with what they hold and with every box where it stands at that moment. The one that comes
 * later in the list waits when they would come too close.
 */
import { itemsOverlap, obstacles, poseHits, STAND_HEIGHT } from '../cell/check.ts'
import type { Obstacle } from '../cell/check.ts'
import { humanoidOf, itemName, toItem, weightOf } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { placedPart } from '../cell/fit.ts'
import { itemsAfter, validMoves } from '../cell/job.ts'
import type { StepKind } from '../cell/job.ts'
import { ridersOf, supportOf } from '../cell/place.ts'
import { Planner, badStart, fingers, go, planMove, tripAt } from '../cell/planner.ts'
import type { Failure, Leg, MovePlan, Plan, PlanInput, PlanResult } from '../cell/planner.ts'
import { carry } from '../cell/route.ts'
import { Stuck, armAt, drives, planTask } from '../cell/shift.ts'
import { SPEED } from '../cell/swing.ts'
import { takes } from '../cell/walker.ts'
import type { WalkerJob } from '../cell/walker.ts'
import { anyTouch } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import type { Pose } from '../kinematics/fk.ts'
import { quatFromAxisAngle, quatMul, toDeg, toRad } from '../kinematics/math.ts'
import { WALK_SPEED, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { humanoids } from '../robots/humanoids.ts'
import { GRIPPER_CLOSED, armModel } from '../robots/models.ts'
import { bodyPoses } from './body.ts'
import { boxSolid } from './check.ts'
import type { Spot } from './gait.ts'
import { poseAt } from './plan.ts'
import type { HumanoidPlan, Moment } from './plan.ts'
import { LIMIT, endOfPlan, planCarry, planWalk } from './task.ts'
import type { CarryInput, CarryResult, Hint } from './task.ts'
import { bodySolids } from './touch.ts'
import { allowance, looked } from './work.ts'

export const hasHumanoidWork = ({ items, moves }: Pick<PlanInput, 'items' | 'moves'>) => moves.some((m) => m.by) && humanoidOf(items) !== undefined
/** Plans whatever there is to plan, whoever has to do it. */
export const planAll = (input: PlanInput, progress?: (done: number) => void): PlanResult => (hasHumanoidWork(input) ? planCrew(input, progress) : planTask(input, progress))

/** Distance kept between the two robots, and metres that they may move between two checks. The same as for the arm and the mobile robot. */
const APART = 0.03
const BETWEEN = 0.05
/** Metres per second that no part of them moves faster than, about: the arm, a hand, and a foot in the middle of a step. */
const PACE = { arm: 1, hands: 1.2, foot: 2.6 }

/** Jobs planned before and the looks they took, so that one more box at the end does not plan all of it again. */
const kept = new Map<string, { result: CarryResult; cost: number }>()
/** What worked for boxes like this one in the same task, the latest first. */
export type Hints = Map<string, Hint[]>
export function carryPlan(input: CarryInput, hints: Hints, tell?: (share: number) => void, limit = LIMIT): CarryResult {
  const box = input.items.find((i) => i.id === input.box)!
  const like = JSON.stringify([input.robot, input.speed, box.size, weightOf(box), box.z, input.goal.z])
  // In production all boxes come from the same place, so what worked at another height helps too.
  const before = [...(hints.get(like) ?? []), ...(input.back ? [...hints].flatMap(([key, list]) => (key === like ? [] : list.slice(0, 1))) : [])]
  // The hints belong to the question, so that a task always gets the same plan, whatever was planned before.
  const key = JSON.stringify([input, before.map((h) => [h.hold, h.pick, h.drop, Object.values(h.rides).map((r) => r.angles)])])
  // A plan is the same for any limit that is enough to find it. A refusal is not.
  let known = kept.get(key)
  if (!known || known.cost > limit) known = kept.get(`${key} ${limit}`)
  if (known) looked(known.cost)
  else {
    const work = allowance(limit)
    const result = planCarry(input, before, tell, limit)
    known = { result, cost: work.spent() }
    if (kept.size > 200) kept.clear()
    kept.set(result.ok ? key : `${key} ${limit}`, known)
  }
  const found = known.result
  if (found.ok) {
    const { hint } = found
    const hold = JSON.stringify(hint.hold)
    hints.set(like, [hint, ...(hints.get(like) ?? []).filter((h) => JSON.stringify(h.hold) !== hold)].slice(0, 3))
  }
  return found
}

/** Would a move of the humanoid work from where it begins, with nothing else going on? A quick look before a whole task is planned. */
export function wouldCarry({ items, moves, place }: PlanInput, index: number, limit: number): boolean {
  const me = humanoidOf(items)
  const move = moves[index]
  const [part, to] = [move.part, move.to].map((id) => items.find((i) => i.id === id)!)
  if (!me) return false
  return carryPlan({
    robot: me.kind, speed: me.pace ?? WALK_SPEED.usual, start: { x: me.x, y: me.y, a: toRad(me.turn) }, items: items.filter((i) => i.id !== me.id), stand: place,
    box: part.id, goal: placedPart(part, to, move.x, move.y, move.turn), onto: to.id,
  }, new Map(), undefined, limit).ok
}

/** A move that has its place in time. */
interface Slot {
  move: number
  by: 'arm' | 'humanoid'
  before: Item
  after: Item
  taken: number
  put: number
}

export function planCrew(input: PlanInput, progress?: (done: number) => void): PlanResult {
  try {
    return { ok: true, plan: crew(input, progress) }
  } catch (e) {
    if (e instanceof Stuck) return e.failure
    throw e
  }
}

function crew(input: PlanInput, progress?: (done: number) => void): Plan {
  const { robot, place, joints, closed, gripper, items, hand } = input
  const me = humanoidOf(items)!
  const id = me.kind
  const { name } = humanoidCatalog[id]
  const speed = me.pace ?? WALK_SPEED.usual
  const moves = validMoves(input.moves, items)
  const driving = drives(input)
  const works = moves.some((m) => !m.by)
  const partOf = (i: number) => items.find((o) => o.id === moves[i].part)!

  // What can be said without planning any movement comes first.
  if (works && !gripper) throw new Stuck('no-gripper', 'The arm has no gripper to pick parts with.', { move: moves.findIndex((m) => !m.by) })
  moves.forEach((m, i) => {
    if (!m.by) return
    const limit = humanoidSpecs[id].payload.value
    if (weightOf(partOf(i)) > limit + 1e-9) throw refused(carryPlan({ robot: id, speed, start: { x: me.x, y: me.y, a: 0 }, items: [partOf(i), items.find((o) => o.id === m.to)!], stand: null, box: m.part, goal: partOf(i), onto: m.to }, new Map()), i, items)
    const mir = items.find((o) => o.kind === 'mir')
    if (driving && mir && (m.to === mir.id || ridersOf(mir.id, itemsAfter(items, moves, i)).has(m.part))) {
      throw new Stuck('station', `The MiR250 drives in this cell. ${name} can put boxes on it or take them off only while it has no path.`, { move: i })
    }
  })
  if (works) {
    const bad = badStart(input, items)
    if (bad) throw new Stuck('start', bad.why, { move: moves.findIndex((m) => !m.by) })
  }

  const rest = closed ? GRIPPER_CLOSED : 0
  const plan: Plan = { robot, ...(hand && { hand }), place, steps: [], seconds: 0, worlds: [items], loads: [], begin: { joints, grip: rest } }
  const jobs: WalkerJob[] = []
  const slots: Slot[] = []
  /** For each move, and for the way back of the arm: the moves that count as done in the world it was planned in. */
  const knows = new Map<number, Set<number>>()
  const hints: Hints = new Map()
  const home: Spot = { x: me.x, y: me.y, a: toRad(me.turn) }
  let world = items
  let armTime = 0
  let q = joints
  const planner = new Planner(robot, place, SPEED, hand)
  planner.steady = true
  const waits = { arm: 0, walker: 0 }

  const spot = (): Spot => (jobs.length ? endOfPlan(jobs.at(-1)!.plan) : home)
  const walkerFree = () => (jobs.length ? jobs.at(-1)!.start + jobs.at(-1)!.plan.seconds : 0)
  const without = (list: readonly Item[]) => list.filter((i) => i.id !== me.id)
  const withMe = (list: readonly Item[]) => list.map((i) => (i.id === me.id ? { ...i, x: spot().x, y: spot().y, turn: toDeg(spot().a) } : i))
  const before = (i: number) => new Set(Array.from({ length: i }, (_, k) => k))

  // ---- both together, seen from the base of the arm

  const turnBack = quatFromAxisAngle([0, 0, 1], -toRad(place.turn))
  const toBase = ({ pos, quat }: Pose): Pose => {
    const [x, y] = toItem(place, pos[0], pos[1])
    return { pos: [x, y, pos[2] - STAND_HEIGHT], quat: quatMul(turnBack, quat) }
  }
  const model = humanoids[id]
  const bodies = new WeakMap<HumanoidPlan, Map<number, { moment: Moment; solids: Solid[] }>>()
  /** The humanoid at a moment, with the box in its hands. */
  const bodyAt = (list: readonly WalkerJob[], t: number) => {
    const job = list.findLast((j) => j.start <= t + 1e-9) ?? list[0]
    const local = job ? Math.round(Math.min(job.plan.seconds, Math.max(0, t - job.start)) * 1e4) / 1e4 : 0
    const of = job?.plan ?? idle
    let known = bodies.get(of)
    if (!known) bodies.set(of, (known = new Map()))
    let found = known.get(local)
    if (!found) {
      const moment = poseAt(of, local)
      const solids = bodySolids(model, bodyPoses(model, moment).map(toBase)).links.flat()
      if (moment.box) solids.push(boxSolid(of.box!.size, toBase(moment.box)))
      known.set(local, (found = { moment, solids }))
    }
    return { ...found, job, busy: Boolean(job && t > job.start && t < job.start + job.plan.seconds) }
  }
  const idle = planWalk({ robot: id, speed, start: home, items: [], stand: null }, home)!
  const still = new Map<Item, Obstacle>()
  const solidOf = (item: Item) => {
    const found = still.get(item) ?? obstacles(place, [item])[0]
    still.set(item, found)
    return found
  }
  /** Boxes that stand somewhere else than the plan of one robot counts on, because the other one is early or late. */
  const elsewhere = (list: readonly Slot[], who: Slot['by'], counted: Set<number>, t: number) =>
    list.flatMap((s) => {
      if (s.by === who || (t >= s.taken && t < s.put)) return []
      const done = t >= s.put
      return done === counted.has(s.move) ? [] : [solidOf(done ? s.after : s.before)]
    })
  const { radius } = armModel(robot, true, hand).reach

  /**
   * The first moment from `from` on when the two come too close, or null. The moments in `sore`
   * were trouble before, so they are looked at first.
   */
  const clash = (list: readonly WalkerJob[], all: readonly Slot[], from: number, sore: readonly number[] = []): number | null => {
    for (const t of sore) if (close(list, all, t, t) !== null) return t
    return close(list, all, from, Math.max(plan.seconds, armTime, ...list.map((j) => j.start + j.plan.seconds)))
  }
  const close = (list: readonly WalkerJob[], all: readonly Slot[], from: number, end: number): number | null => {
    for (let t = from; ; ) {
      const body = bodyAt(list, t)
      const { pos } = body.moment.root
      const step = plan.steps.findLast((s) => s.start <= t + 1e-9)
      const arm = armAt(plan, t, plan.steps.length > 0)
      const near = Math.hypot(pos[0] - place.x, pos[1] - place.y) - radius - 1.2
      const mine = knows.get(body.job?.move ?? -1) ?? NOBODY
      const its = knows.get(step?.move ?? -1) ?? NOBODY
      const world: Obstacle[] = [...elsewhere(all, 'arm', its, t), ...(near < 0 ? [{ id: me.id, solids: body.solids }] : [])]
      if (world.length) {
        const hits = poseHits(robot, arm.joints, gripper ? arm.grip : null, world, arm.load, APART, hand)
        if (hits.items.length || hits.load?.items.length) return t
      }
      const others = elsewhere(all, 'humanoid', mine, t)
      if (plan.mir) {
        const parts = plan.worlds[Math.min(step?.move ?? 0, plan.worlds.length - 1)]
        const riders = ridersOf(plan.mir.id, parts)
        others.push(...obstacles(place, carry(parts.filter((i) => i.id === plan.mir!.id || riders.has(i.id)), plan.mir.id, tripAt(plan.mir, t))))
      }
      if (others.some((o) => anyTouch(body.solids, o.solids, APART))) return t
      if (t >= end) return null
      const moving = body.job?.plan.steps.some((s) => s.start <= t - body.job!.start + 0.05 && s.start + s.seconds >= t - body.job!.start - 0.05) ?? false
      const pace = (t < armTime ? PACE.arm : 0) + (body.busy ? (moving ? PACE.foot : PACE.hands) : 0) + (plan.mir ? 1 : 0)
      // Far from each other there is time until they can meet.
      const skip = plan.mir || others.length || world.length ? 0 : near / 2
      t = Math.min(end, t + Math.max(skip, Math.min(0.1, BETWEEN / Math.max(pace, 0.3))))
    }
  }

  // ---- the arm

  const push = (move: number, kind: StepKind, legs: Leg[], note?: string) => {
    const seconds = legs.reduce((sum, l) => sum + l.seconds, 0)
    plan.steps.push({ move, kind, start: armTime, seconds, legs, ...(note && { note }), path: planner.path(legs) })
    armTime += seconds
    plan.seconds = Math.max(plan.seconds, armTime)
  }
  const wait = (move: number, until: number) => {
    if (until <= armTime + 1e-6) return
    waits.arm += until - armTime
    push(move, 'wait', [{ seconds: until - armTime, track: null, grip: Array(2).fill(plan.steps.at(-1)?.legs.at(-1)?.grip[1] ?? rest) as [number, number] }], `The arm waits for ${name}.`)
  }
  /** Lets the arm do something as early as it can without coming too close. False when the humanoid stands there for good. */
  const armDoes = (move: number, from: number, act: () => Slot | null): boolean => {
    const mark = [plan.steps.length, armTime, plan.seconds, waits.arm] as const
    const undo = () => {
      plan.steps.length = mark[0]
      ;[, armTime, plan.seconds, waits.arm] = mark
    }
    let start = Math.max(armTime, from)
    for (let tries = 0; tries < 60; tries++) {
      wait(move, start)
      const slot = act()
      const at = clash(jobs, slot ? [...slots, slot] : slots, Math.min(start, mark[1]))
      if (at === null) {
        if (slot) slots.push(slot)
        return true
      }
      undo()
      const job = jobs.findLast((j) => j.start <= at + 1e-9)
      if (!job || at >= job.start + job.plan.seconds) {
        // It stands still there. Only a job that is still to come would take it away.
        const next = jobs.find((j) => j.start > at)
        if (!next) return false
        start += Math.max(0.2, next.start - at)
        continue
      }
      const stage = job.plan.stages.findLast((s) => job.start + s.start <= at + 1e-9)!
      start += Math.max(0.2, job.start + stage.start + stage.seconds - at)
    }
    return false
  }
  const goHome = (move: number): boolean => {
    const back = planner.home(q, joints, withMe(world))
    if (!back) return false
    knows.set(move, before(Math.min(move, slots.length)))
    const done = armDoes(move, armTime, () => {
      push(move, 'return', [go(back, 0), ...(closed && move === moves.length ? [fingers(0, GRIPPER_CLOSED)] : [])])
      return null
    })
    if (done) q = back.q.at(-1)!
    return done
  }

  // ---- the humanoid

  /** Lets the humanoid do a job as early as it can. False when the arm is in its way for good. */
  const walkerDoes = (move: number, job: HumanoidPlan, from: number): boolean => {
    const free = walkerFree()
    const sore: number[] = []
    let start = Math.max(free, from)
    for (let tries = 0; tries < 60; tries++) {
      const next: WalkerJob = { move, start, plan: job }
      const [taken, put] = takes(next)
      const slot: Slot | null = job.box && { move, by: 'humanoid', before: job.box, after: job.goal!, taken, put }
      const at = clash([...jobs, next], slot ? [...slots, slot] : slots, free, sore.map((t) => start + t))
      if (at === null) {
        waits.walker += start - free
        jobs.push(next)
        if (slot) slots.push(slot)
        plan.seconds = Math.max(plan.seconds, start + job.seconds)
        return true
      }
      if (at > start && !sore.includes(at - start)) sore.push(at - start)
      const step = plan.steps.findLast((s) => s.start <= at + 1e-9)
      const until = step && at < step.start + step.seconds ? step.start + step.seconds : null
      if (until === null && !(plan.mir && at < plan.seconds)) return false
      start += Math.max(0.2, (until ?? at + 0.5) - at)
    }
    return false
  }
  /** Out of the way of the arm, back to where it began. */
  const stepAside = (move: number): boolean => {
    const { x, y } = spot()
    if (Math.hypot(x - home.x, y - home.y) < 0.05) return false
    const walk = planWalk({ robot: id, speed, start: spot(), items: without(world), stand: place }, home)
    return walk !== null && walkerDoes(move, walk, 0)
  }
  const between = (i: number, what: string): never => {
    throw new Stuck('between', `${what} ${name} and the arm would come too close to each other there.`, { move: i, world })
  }

  /** When everything that a move needs from the other robot is done. */
  const needs = (i: number, by: Slot['by'], part: Item, goal: Item): number =>
    Math.max(0, ...slots.filter((s) => s.by !== by && (s.before.id === part.id || moves[i].to === s.before.id || itemsOverlap(goal, s.before) || supportOf(s.before, plan.worlds[s.move])?.id === part.id)).map((s) => s.put))

  const armMove = (i: number) => {
    const move = moves[i]
    const part = world.find((o) => o.id === move.part)!
    const goal = placedPart(part, world.find((o) => o.id === move.to)!, move.x, move.y, move.turn)
    const attempt = () => planMove(planner, q, plan.steps.length ? 0 : rest, move, i, withMe(world))
    let found = attempt()
    if (!found.ok && found.cause !== 'load' && found.cause !== 'covered' && jobs.length) {
      // Perhaps only because the humanoid stands there. It has to be done first, and then go away.
      const { x, y } = spot()
      const free = planMove(planner, q, plan.steps.length ? 0 : rest, move, i, items.length ? withoutMe(world) : world)
      if (free.ok && Math.hypot(x - home.x, y - home.y) > 0.05 && stepAside(i - 1)) found = attempt()
    }
    if (!found.ok) throw new Stuck(found.cause, found.why, { ...found, move: i, world: withMe(world) })
    const good: MovePlan = found
    knows.set(i, before(i))
    const act = (): Slot => {
      for (const [kind, legs] of Object.entries(good.legs) as [StepKind, Leg[]][]) push(i, kind, legs, kind === 'move' ? good.note : undefined)
      const own = plan.steps.filter((s) => s.move === i)
      return { move: i, by: 'arm', before: part, after: goal, taken: own.find((s) => s.kind === 'lift')!.start, put: own.find((s) => s.kind === 'release')!.start }
    }
    plan.loads[i] = good.load
    const from = needs(i, 'arm', part, goal)
    if (!armDoes(i, from, act) && !(stepAside(i - 1) && armDoes(i, from, act))) between(i, `The arm cannot take ${itemName(part)} while ${name} stands where it is.`)
    q = good.end
  }
  const withoutMe = (list: readonly Item[]) => without(list)

  const humanoidMove = (i: number) => {
    const move = moves[i]
    const part = world.find((o) => o.id === move.part)!
    const to = world.find((o) => o.id === move.to)!
    const goal = placedPart(part, to, move.x, move.y, move.turn)
    const attempt = (list: readonly Item[]) => carryPlan({ robot: id, speed, start: spot(), items: without(list), stand: place, box: part.id, goal, onto: to.id }, hints, (share) => progress?.(i + share))
    const mir = plan.mir && world.find((o) => o.id === plan.mir!.id)
    const riders = mir ? ridersOf(mir.id, world) : new Set<string>()
    // A mobile robot that drives is not a thing that stands there. It is looked at moment by moment.
    const found = attempt(mir ? world.filter((o) => o.id !== mir.id && !riders.has(o.id)) : world)
    if (!found.ok) throw refused(found, i, world)
    knows.set(i, before(i))
    plan.loads[i] = { id: part.id, pos: [0, 0, 0], quat: [0, 0, 0, 1] }
    const from = needs(i, 'humanoid', part, goal)
    if (walkerDoes(i, found.plan, from)) return found.plan.goal!
    // The arm rests in its way. From its start pose it may be out of it.
    if (!driving && plan.steps.length && goHome(i) && walkerDoes(i, found.plan, from)) return found.plan.goal!
    if (mir) {
      const later = attempt(carry(world, mir.id, tripAt(plan.mir!, plan.seconds)))
      if (later.ok && walkerDoes(i, later.plan, plan.seconds)) return later.plan.goal!
    }
    return between(i, `${name} cannot carry ${itemName(part)} there while the arm${mir ? ' and the MiR250 are' : ' is'} where it is.`.replace('are where it is', 'are where they are'))
  }

  const settle = (i: number, after: Item | null) => {
    // The humanoid may have turned the box half way round, which looks the same.
    world = after ? world.map((o) => (o.id === after.id ? after : o)) : itemsAfter(world, [moves[i]])
    plan.worlds[i + 1] = world
    progress?.(i + 1)
  }

  if (driving) {
    // The arm and the mobile robot keep the plan they have without the humanoid. It works around them.
    const own = moves.flatMap((m, i) => (m.by ? [] : [i]))
    const late = moves.findIndex((m, i) => m.by && own.some((k) => k > i && linked(moves[k], m)) && own.some((k) => k < i))
    if (late >= 0) throw new Stuck('order', `The arm needs ${itemName(partOf(late))} from ${name} in the middle of its work with the MiR250. Put the parts of ${name} first.`, { move: late })
    const first = moves.flatMap((m, i) => (m.by && own.some((k) => k > i && linked(moves[k], m)) ? [i] : []))
    for (const i of first) settle(i, humanoidMove(i))
    const from = Math.max(0, ...slots.map((s) => s.put))
    const done = new Set(first)
    const result = planTask({ ...input, items: withMe(world), moves: own.map((i) => moves[i]) })
    if (!result.ok) throw new Stuck(result.cause, result.why, { ...result, move: result.move < 0 ? 0 : (own[result.move] ?? 0) })
    const { plan: block } = result
    const wider = (k: number) => own[k] ?? moves.length
    if (from > 0) {
      plan.steps.push({ move: own[0] ?? 0, kind: 'wait', start: 0, seconds: from, legs: [{ seconds: from, track: null, grip: [rest, rest] }], path: [], note: `The arm waits for ${name}.` })
      waits.arm += from
    }
    for (const s of block.steps) plan.steps.push({ ...s, start: s.start + from, move: own.length ? wider(s.move) : 0 })
    armTime = plan.seconds = Math.max(plan.seconds, from + block.seconds)
    plan.mir = { ...block.mir!, stretches: [...(from ? [{ kind: 'wait' as const, start: 0, seconds: from, node: 0, at: block.mir!.stretches[0].poses?.[0] ?? block.mir!.stretches[0].at }] : []), ...block.mir!.stretches.map((s) => ({ ...s, start: s.start + from }))] }
    block.loads.forEach((l, k) => (plan.loads[own[k]] = l))
    // The world of a move is the one the arm has then. The boxes of the humanoid are put in by time.
    for (let i = 0; i <= moves.length; i++) plan.worlds[i] = block.worlds[Math.min(block.worlds.length - 1, own.filter((k) => k < i).length)]
    for (const k of [...own, moves.length]) knows.set(k, done)
    own.forEach((k, n) => {
      const mine = plan.steps.filter((s) => s.move === k)
      const [taken, put] = [mine.find((s) => s.kind === 'lift')!.start, mine.find((s) => s.kind === 'release')!.start]
      slots.push({ move: k, by: 'arm', before: block.worlds[n].find((i) => i.id === moves[k].part)!, after: block.worlds[n + 1].find((i) => i.id === moves[k].part)!, taken, put })
    })
    world = block.worlds.at(-1)!
    const all = plan.worlds.slice()
    moves.forEach((m, i) => {
      if (!m.by || done.has(i)) return
      const goal = humanoidMove(i)
      knows.set(i, new Set([...own, ...before(i)]))
      world = world.map((o) => (o.id === goal.id ? goal : o))
      progress?.(i + 1)
    })
    plan.worlds = all
  } else {
    moves.forEach((m, i) => settle(i, m.by ? humanoidMove(i) : (armMove(i), null)))
    if (works && plan.steps.length) goHome(moves.length)
  }

  if (!plan.steps.length) {
    plan.steps.push({ move: 0, kind: 'wait', start: 0, seconds: plan.seconds, legs: [{ seconds: plan.seconds, track: null, grip: [rest, rest] }], path: [] })
  }
  plan.walker = { id: me.id, robot: id, speed, jobs, waits }
  return plan
}
const NOBODY: ReadonlySet<number> & Set<number> = new Set()
const linked = (a: { part: string; to: string }, b: { part: string; to: string }) => a.part === b.part || a.to === b.part || a.part === b.to

/** The words of a refusal, as a failure of a move. */
function refused(result: CarryResult, move: number, world: Item[]): Stuck {
  if (result.ok) throw new Error('This was planned')
  const { cause, why, end, blocker } = result
  return new Stuck(cause satisfies Failure['cause'], why, { move, ...(end && { end }), blocker, world })
}
