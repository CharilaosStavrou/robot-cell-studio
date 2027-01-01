/**
 * The movements of the arm in a production line. A line repeats itself, so there are only as
 * many different movements as there are places to take a part from and to put one down. Each of
 * them is planned and checked for collisions once, with everything in the way that can be in the
 * way at that moment: a full queue on the belt, the parts already on the pallet, an open door.
 */
import { solvePostures } from '../kinematics/ik.ts'
import { quatFromAxisAngle, quatMul } from '../kinematics/math.ts'
import type { RobotModel } from '../kinematics/model.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { isFree, obstacles, poseHits } from './check.ts'
import type { Obstacle, Place } from './check.ts'
import { markersOf } from './dock.ts'
import { itemName, surfaces, toCell, toItem, wrapTurn } from './items.ts'
import type { Item } from './items.ts'
import { gridMoves, gridRoom, gridShape, itemsAfter } from './job.ts'
import type { Move, StepKind } from './job.ts'
import { beltLength, handLayer, laidFor, lineBase, lineProblem, pitchOf, stationOf, stopOn } from './line.ts'
import type { Line, LinePart, Spot } from './line.ts'
import type { HumanoidPlan } from '../humanoid/plan.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { CLEARANCE, Planner, go, planMove } from './planner.ts'
import type { Failure, Leg, Plan } from './planner.ts'
import { carry, checkTop, mirOf, nodesOf } from './route.ts'
import type { Pose2, Route } from './route.ts'
import { Stuck, armAt, driveTo, runAt } from './shift.ts'
import type { Run } from './shift.ts'
import { armPhrases } from './words.ts'

export interface LineInput {
  robot: RobotId
  gripper: boolean
  /** Which gripper, when it is not the 2F-85. */
  hand?: Hand
  /** The pose the arm waits in. It has to be clear of the door and of the path of the mobile robot. */
  joints: number[]
  place: Place
  items: Item[]
  line: Line
  route?: Route
  /** Only whoever does the line stands in the cell: no arm and no stand when that is a humanoid. So it is in a comparison. */
  alone?: true
  /** The cell does not say where the humanoid stands. So it stands where it waits for the boxes. */
  anywhere?: true
}

/** Seconds after the start of a movement. */
export interface Marks {
  seconds: number
  /** The part leaves the place it stood on, and is clear of it. */
  taken: number
  lifted: number
  /** The arm is out of the way of the belt the part came from. */
  clear: number
  /** The arm begins to set the part down, and has let go of it. */
  placing: number
  put: number
  /** The arm is out of the way of what it put the part on. */
  gone: number
  /** The way of the mobile robot leads through this movement, so only one of them may move at a time. */
  crosses: boolean
}
export interface Act extends Marks {
  plan: Plan
}
export type ActKind = 'load' | 'unload' | 'move'

/** How the line is laid out: every place a part can be at. */
export interface Layout {
  line: Line
  place: Place
  /** Without parts. The door of the machine is open, and the mobile robot stands at its station. */
  base: Item[]
  pick: Spot | null
  fixture: Spot | null
  /** Height of the table in the machine. */
  inside: number
  drop: Spot | null
  /** Places on the pallet or the table, layer by layer, and a part standing on each. */
  stack: Spot[]
  piled: Item[]
  /** Places on the mobile robot. When it brings parts and takes them away, the first is free on arrival. */
  top: Spot[]
  /** Parts per trip. */
  count: number
  /** Metres from one part to the next on a belt, and how many fit in front of the sensor. */
  pitch: number
  room: number
  mobile: { id: string; inn: Run; out: Run; outside: Pose2 } | null
}
export interface Kit {
  layout: Layout
  /** Every movement there is. `keyOf` says which one a part needs. */
  acts: Record<string, Act>
  /** Movements straight from one place to another: this many come first, then these repeat. */
  moves: { lead: number; repeat: number }
  rest: number[]
  /** When a humanoid does the line. Then the arm stands still, and `acts` is empty. */
  walker?: WalkerKit
}
/** One box of the humanoid: from where it waits to the box, to its place, and back. */
export interface WalkAct extends Marks {
  walk: HumanoidPlan
}
export interface WalkerKit {
  id: string
  robot: HumanoidId
  /** From where it stands in the cell to where it waits for boxes, or null when that is the same spot. */
  come: HumanoidPlan | null
  acts: Record<string, WalkAct>
  /** To the battery station and back. Null without one. */
  trip: { there: HumanoidPlan; back: HumanoidPlan } | null
  /** A free place for a station with a way to it, when there is none. */
  offer: Item | null
}

/** Which movement the arm makes for a part with this number, counted from 0. */
export function keyOf({ layout, moves }: Pick<Kit, 'layout' | 'moves'>, kind: ActKind, n: number): string {
  if (kind === 'move') return `move ${n < moves.lead ? n : moves.lead + ((n - moves.lead) % moves.repeat)}`
  const p = pattern(layout, layout.base)
  return kind === 'load' ? `load ${p.source(n)} ${n ? p.slot(n - 1) : null}` : `unload ${p.slot(n)}`
}
export const actOf = (kit: Kit, kind: ActKind, n: number): Act => kit.acts[keyOf(kit, kind, n)]
export const walkOf = (kit: Kit, n: number): WalkAct => kit.walker!.acts[keyOf(kit, 'move', n)]
/** The durations of a movement, whoever makes it. */
export const marksOf = (kit: Kit, kind: ActKind, n: number): Marks => (kit.walker ? walkOf(kit, n) : actOf(kit, kind, n))

export const PART = 'box-9000'
export const other = (n: number) => `box-${9001 + n}`

/** A part as it stands on a spot. */
export function partAt(layout: Pick<Layout, 'line'>, items: readonly Item[], spot: Spot, id: string): Item {
  const on = items.find((i) => i.id === spot.to)!
  const [x, y] = toCell(on, spot.x, spot.y)
  const { make, size, weight } = layout.line.part
  return { id, kind: 'box', x, y, z: on.z + surfaces(on)[0].z, turn: wrapTurn(on.turn + spot.turn), size, weight, make }
}

/** A row of parts on a belt, from one spot on. `way` is minus one for upstream. */
export function rowOn(layout: Pick<Layout, 'line' | 'base' | 'pitch'>, belt: Item, spot: Spot, way: 1 | -1, first: number, id: number): Item[] {
  const { line, base, pitch } = layout
  const out: Item[] = []
  for (let k = first; ; k++) {
    const x = spot.x + way * k * pitch
    if (Math.abs(x) + beltLength(line.part, laidFor(line)) / 2 > belt.size[0] / 2 + 1e-6) return out
    out.push(partAt(layout, base, { ...spot, x }, other(id + k)))
  }
}
/** Parts on the pallet or the mobile robot, those with these numbers. */
export function pileOn(layout: Pick<Layout, 'line' | 'base'>, spots: readonly Spot[], filled: readonly number[], under: readonly Item[] = layout.base): Item[] {
  let world = under as Item[]
  for (const i of filled) world = [...world, partAt(layout, world, spots[i], other(i))]
  return world.slice(under.length)
}
/** The space over a belt that parts move through, for the time after a part was taken or put down. */
export function spaceOver(belt: Item, spot: Spot, way: 1 | -1, part: LinePart, long: number): Item {
  const end = (belt.size[0] / 2) * way
  const [a, b] = [spot.x - (way * long) / 2, end]
  const [x, y] = toCell(belt, (a + b) / 2, spot.y)
  const across = halfWidth(part.size, spot.turn)
  return { id: belt.id, kind: 'box', x, y, z: belt.z + belt.size[2], turn: belt.turn, size: [Math.abs(b - a), across * 2, part.size[2]] }
}
/** The places on a pallet or a table, layer by layer. A part of a higher layer stands on the one below. */
export function stackOf(layer: readonly Spot[], layers: number): Spot[] {
  const stack: Spot[] = []
  for (let l = 0; l < layers; l++) layer.forEach((s) => stack.push(l === 0 ? s : { to: other(stack.length - layer.length), x: 0, y: 0, turn: 0 }))
  return stack
}

const PLACES: [number, number, number][] = [[0, 0, 0], [0, 0, 90], [0, -0.15, 0], [0, -0.15, 90], [0, -0.3, 0], [0, -0.3, 90]]
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** Everything that repeats: which place a part with this number uses, and where the arm is before and after. */
export function pattern({ line, stack, count }: Pick<Layout, 'line' | 'stack' | 'count'>, items: readonly Item[]) {
  const kind = (id: string) => items.find((i) => i.id === id)!.kind
  const [fromMobile, toMobile] = [kind(line.from) === 'mir', kind(line.to) === 'mir']
  const both = fromMobile && toMobile
  const spots = toMobile ? count : stack.length || 1
  const takes = fromMobile ? count : 1
  /** The place where part `n` is put down in the end, and where it is taken from at first. */
  const slot = (n: number) => (both ? (n + 1) % count : n % spots)
  const source = (n: number) => (both ? (n % count) + 1 : n % takes)
  /** Does the arm go back to its waiting pose after part `n` has left? */
  const rests = (n: number) => !both && ((spots > 1 && slot(n) === spots - 1) || (toMobile && slot(n) === count - 1) || (fromMobile && line.machine !== null && spots > 1) || (fromMobile && line.machine === null && source(n) === count - 1))
  return { fromMobile, toMobile, both, spots, takes, slot, source, rests, repeat: (spots * takes) / gcd(spots, takes) }
}

const kept = new Map<string, Act | Failure>()
const KEEP = 1500

/** Plans every movement the line needs. `progress` hears how many of how many are done. */
export function planLine(input: LineInput, progress?: (done: number, of: number) => void): { ok: true; kit: Kit } | Failure {
  try {
    return { ok: true, kit: build(input, progress) }
  } catch (e) {
    if (e instanceof Stuck) return { ...e.failure, why: plain(e.failure.why) }
    throw e
  }
}
/** The parts of a line have no numbers of their own that would mean something to the user. */
export const plain = (why: string) =>
  why
    .replaceAll(itemName({ id: PART, kind: 'box' }), 'the part')
    .replace(/Box 9\d{3}/g, 'another part')
    .replace(/(^|[.:] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/^The part: Too heavy/, 'The part is too heavy')

function build(input: LineInput, progress?: (done: number, of: number) => void): Kit {
  const { robot, gripper, joints, place, line, route, hand } = input
  const wrong = lineProblem(line, input.items, route)
  if (wrong) throw new Stuck('empty', wrong.why, { blocker: wrong.blocker })
  if (!gripper) throw new Stuck('no-gripper', 'The arm has no gripper to pick parts with.')
  const bare = lineBase(line, input.items, place)
  const planner = new Planner(robot, place, line.pace, hand)
  planner.via = joints
  planner.choices = 2
  const { part } = line
  const find = (id: string) => bare.find((i) => i.id === id)!
  const [from, to] = [find(line.from), find(line.to)]
  const both = from === to
  const pitch = pitchOf(line)
  const long = beltLength(part, laidFor(line))

  // The mobile robot: its places, and its way in with what it brings and out with what it takes.
  const mir = [from, to].find((i) => i.kind === 'mir')
  const count = mir ? line.trip.count : 1
  const sample: Item = { id: PART, kind: 'box', x: 0, y: 0, z: 0, turn: 0, size: part.size, weight: part.weight, make: part.make }
  const spotsOn = (on: Item, columns: number, rows: number, number: number): Spot[] => {
    const parts = Array.from({ length: number }, (_, i) => ({ ...sample, id: other(i) }))
    return gridMoves(parts, on, { columns, rows }, place, []).map(({ x, y, turn }) => ({ to: on.id, x, y, turn }))
  }
  let top: Spot[] = []
  let base = bare
  let mobile: Layout['mobile'] = null
  const station = mir ? stationOf(mir, route) : -1
  if (mir) {
    const number = count + (both ? 1 : 0)
    const room = gridRoom(part, mir)
    const most = room.columns * room.rows
    if (number > most) {
      const free = both ? `, and one place has to be free to swap parts` : ''
      throw new Stuck('top', `${most} parts of this size fit on the MiR250${free}. Choose ${most - (both ? 1 : 0)} parts per trip or fewer.`, { blocker: mir.id })
    }
    const shape = gridShape(number, room)
    const start: Pose2 = { x: mir.x, y: mir.y, turn: mir.turn }
    const nodes = nodesOf(mir, route!)
    const markers = markersOf(nodes, mir, bare)
    const at = (pose: Pose2) => carry(bare, mir.id, pose)
    const full = (items: Item[]) => [...items, ...spotsOn(items.find((i) => i.id === mir.id)!, shape.columns, shape.rows, number).slice(0, count).map((s, i) => partAt({ line }, items, s, other(500 + i)))]
    const load = checkTop(full(at(start)), mir)
    if (!load.ok) throw new Stuck('top', load.text, { blocker: mir.id })
    const drive = (a: number, b: number, pose: Pose2, items: Item[]) => driveTo(nodes, a, b, pose, mirOf(items)!, items, { place, markers }, () => {})
    const still: Run = { stretches: [], seconds: 0, end: start, to: 0 }
    const inn = station === 0 ? still : drive(0, station, start, from.kind === 'mir' ? full(at(start)) : at(start))
    base = at(inn.end)
    top = spotsOn(mirOf(base)!, shape.columns, shape.rows, number)
    const last = nodes.length - 1
    const out = station === last ? { ...still, end: inn.end } : drive(station, last, inn.end, to.kind === 'mir' ? full(base) : base)
    mobile = { id: mir.id, inn, out, outside: out.end }
  }

  const stack: Spot[] = []
  if (to.kind === 'pallet' || to.kind === 'table') {
    const room = gridRoom(part, to)
    const columns = Math.min(room.columns, line.stack.columns)
    const rows = Math.min(room.rows, line.stack.rows)
    stack.push(...stackOf(line.hands ? handLayer(line, from, to) : spotsOn(to, columns, rows, columns * rows), line.stack.layers))
  }
  const pick = from.kind === 'conveyor' ? stopOn(line, from, place) : null
  const drop = to.kind === 'conveyor' ? stopOn(line, to, place) : null
  const room = pick ? Math.max(1, Math.floor((pick.x + from.size[0] / 2 - long / 2) / pitch + 1e-6) + 1) : 0
  const layout: Layout = { line, place, base, pick, fixture: null, inside: 0, drop, stack, piled: [], top, count, pitch, room, mobile }
  const p = pattern(layout, base)

  const placed = (spots: readonly Spot[], filled: readonly number[]) => pileOn(layout, spots, filled)
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => i)
  const queue = pick ? rowOn(layout, from, pick, -1, 1, 600) : []
  const gone = drop ? rowOn(layout, to, drop, 1, 1, 700) : []

  const corridor = (belt: Item | null, spot: Spot | null, way: 1 | -1): Obstacle[] => (belt && spot ? obstacles(place, [spaceOver(belt, spot, way, part, long)]) : [])
  const [inFront, behind] = [corridor(pick && from, pick, -1), corridor(drop && to, drop, 1)]

  // Everywhere the mobile robot is while it drives near the arm, with a box around its load.
  const lane: Item[] = []
  if (mobile && mir) {
    const tall = mir.size[2] + part.size[2]
    const reach = planner.model.reach.radius + 1
    for (const run of [mobile.inn, mobile.out]) {
      for (let t = 0; t <= run.seconds; t += 0.1) {
        const pose = runAt(run, t)
        const last = lane.at(-1)
        if (Math.hypot(pose.x - place.x, pose.y - place.y) > reach) continue
        if (last && Math.hypot(last.x - pose.x, last.y - pose.y) < 0.12 && Math.abs(last.turn - pose.turn) < 8) continue
        lane.push({ ...sample, id: mir.id, x: pose.x, y: pose.y, turn: pose.turn, size: [mir.size[0], mir.size[1], tall] })
      }
    }
  }
  const way = obstacles(place, lane)
  const wayKey = JSON.stringify(lane.map((l) => [l.x, l.y, l.turn, l.size].flat().map((v) => Math.round(v * 1000))))
  /** Room kept between the arm and the driving robot. */
  const APART = 0.06

  // The waiting pose has to be free of everything that can move, with the door shut.
  const then = [...base.map((i) => (i.door === undefined ? i : { ...i, door: 0 })), ...queue, ...(pick ? [partAt(layout, base, pick, other(599))] : []), ...gone, ...placed(stack, upTo(stack.length))]
  const waiting = obstacles(place, then)
  /** What is wrong with a pose to wait in, or null. */
  const unfit = (q: readonly number[]): { why: string; blocker: string | null } | null => {
    const hits = poseHits(robot, q, 0, waiting, null, CLEARANCE, hand)
    if (!isFree(hits)) return { why: `In the pose where the arm waits, ${armPhrases(robot, hits, then)[0]} or comes too close to it.`, blocker: hits.items[0]?.id ?? null }
    if (way.length && poseHits(robot, q, 0, way, null, APART, hand).items.length) return { why: 'In the pose where the arm waits, it is in the way of the MiR250.', blocker: mir!.id }
    return null
  }
  const bad = unfit(joints)
  if (bad) throw new Stuck('start', bad.why, { blocker: bad.blocker, joints: waitingPose(planner.model, toItem(place, ...middleOf(base, line, station >= 0 ? mir!.id : null)), (q) => !unfit(q)) })

  /** Plans one movement of the arm: take, carry, put down, and back to the waiting pose if asked. */
  const make = (q: number[], move: Move, world: Item[], home: boolean): Act => {
    const key = JSON.stringify([robot, place, line.pace, q, move, world, home, joints, wayKey, pick, drop, part, ...(hand ? [hand] : [])])
    let found = kept.get(key)
    if (!found) {
      found = compute(q, move, world, home)
      if (kept.size >= KEEP) kept.delete(kept.keys().next().value!)
      kept.set(key, found)
    }
    if ('ok' in found) throw new Stuck(found.cause, found.why, { ...found, world })
    return found
  }
  const compute = (q: number[], move: Move, world: Item[], home: boolean): Act | Failure => {
    planner.homeward = home ? joints : null
    const found = planMove(planner, q, 0, move, 0, world)
    if (!found.ok) return found
    const after = itemsAfter(world, [move])
    const plan: Plan = { robot, ...(hand && { hand }), place, steps: [], seconds: 0, worlds: [world, after], loads: [found.load], begin: { joints: q, grip: 0 } }
    const push = (index: number, kind: StepKind, legs: Leg[]) => {
      const seconds = legs.reduce((sum, l) => sum + l.seconds, 0)
      plan.steps.push({ move: index, kind, start: plan.seconds, seconds, legs, path: [] })
      plan.seconds += seconds
    }
    for (const [kind, legs] of Object.entries(found.legs) as [StepKind, Leg[]][]) push(0, kind, legs)
    const ends = (kind: StepKind) => {
      const s = plan.steps.find((o) => o.kind === kind)!
      return [s.start, s.start + s.seconds]
    }
    /** The moment after which the arm and its load stay out of a space, or null when they never do. */
    const free = (space: Obstacle[], since: number): number | null => {
      if (!space.length) return since
      const step = 0.03
      let t = plan.seconds
      while (t > since) {
        const { joints: j, grip, load } = armAt(plan, t)
        if (!isFreeOf(poseHits(robot, j, grip, space, load, CLEARANCE, hand))) return t >= plan.seconds ? null : Math.min(plan.seconds, t + step)
        t -= step
      }
      return since
    }
    const isFreeOf = (h: ReturnType<typeof poseHits>) => !h.items.length && !h.load?.items.length
    const [taken, lifted] = ends('lift')
    const [placing] = ends('place')
    const put = ends('release')[1]
    const ready = home || free(inFront, lifted) === null || free(behind, put) === null
    if (ready) {
      const back = planner.home(found.end, joints, after, true)
      if (!back) return { ok: false, cause: 'way', move: 0, blocker: null, why: `No free way back to the waiting pose was found after the arm has put the part on ${itemName(world.find((i) => i.id === move.to)!)}.` }
      push(1, 'return', [go(back, 0)])
    }
    const [clear, away] = [free(inFront, lifted) ?? plan.seconds, free(behind, put) ?? plan.seconds]
    let crosses = false
    for (let t = 0; way.length && t < plan.seconds && !crosses; t += 0.05) {
      const { joints: j, grip, load } = armAt(plan, t)
      crosses = !isFreeOf(poseHits(robot, j, grip, way, load, APART, hand))
    }
    return { plan, seconds: plan.seconds, taken, lifted, clear, placing, put, gone: Math.max(put, away), crosses }
  }

  const moveTo = (spot: Spot): Move => ({ part: PART, to: spot.to, x: spot.x, y: spot.y, turn: spot.turn })
  const trip = (state: (i: number) => boolean) => (mir ? placed(top, upTo(top.length).filter(state)) : [])
  /** The parts on the sink after part `n` has been put there, and before when `n` is still to come. */
  const sunk = (n: number, itself: boolean): Item[] => {
    if (drop) return gone
    if (stack.length) return placed(stack, upTo(p.slot(n) + (itself ? 1 : 0)))
    if (!p.both) return trip((i) => i < p.slot(n) + (itself ? 1 : 0))
    return []
  }
  layout.piled = placed(stack, upTo(stack.length))
  const kit: Kit = { layout, acts: {}, moves: { lead: 0, repeat: p.repeat }, rest: joints }
  const once = (kind: ActKind, n: number, plan: () => Act): Act => (kit.acts[keyOf(kit, kind, n)] ??= plan())
  const endOf = (a: Act) => (a.plan.steps.at(-1)!.kind === 'return' ? joints : lastPose(a))

  const load = (n: number): Act =>
    once('load', n, () => {
      const j = p.source(n)
      // Before this, the arm has put the part before on its place, or it waits.
      const q = n === 0 ? joints : endOf(unload(n - 1))
      const others = p.both
        ? trip((i) => i !== j)
        : [...(p.fromMobile ? trip((i) => i > j) : []), ...(n > 0 ? sunk(n - 1, true) : [])]
      const own = p.fromMobile ? [partAt(layout, base, top[j], PART)] : [partAt(layout, base, pick!, PART), ...queue]
      return make(q, moveTo(layout.fixture!), [...base, ...own, ...others], true)
    })
  const unload = (n: number): Act =>
    once('unload', n, () => {
      const k = p.slot(n)
      // For the mobile robot that brings and takes: raw parts on the places after this one.
      const others = p.both ? trip((i) => i !== k) : [...sunk(n, false), ...queue, ...(pick ? [partAt(layout, base, pick, other(599))] : []), ...(p.fromMobile ? trip(() => true) : [])]
      const world = [...base, partAt(layout, base, layout.fixture!, PART), ...others]
      return make(joints, moveTo(drop ?? stack[k] ?? top[k]), world, p.rests(n))
    })
  const move = (n: number, home = p.rests(n)): Act =>
    once('move', n, () => {
      const q = n === 0 || p.rests(n - 1) ? joints : endOf(move(n - 1))
      const own = pick ? [partAt(layout, base, pick, PART), ...queue] : [partAt(layout, base, top[p.source(n)], PART), ...trip((t) => t > p.source(n))]
      return make(q, moveTo(drop ?? stack[p.slot(n)] ?? top[p.slot(n)]), [...base, ...own, ...sunk(n, false)], home)
    })
  const act = { load, unload, move }

  if (line.machine === null && p.repeat === 1 && !p.rests(0)) {
    // From one belt to another: the arm ends where it began, or else it goes back to its waiting pose each time.
    kit.moves = { lead: 1, repeat: 1 }
    const [first, second] = [move(0), move(1)]
    if (!endOf(first).every((v, k) => Math.abs(v - endOf(second)[k]) < 2e-3)) {
      Object.assign(kit, { acts: {}, moves: { lead: 0, repeat: 1 } })
      move(0, true)
    }
  }
  if (line.machine !== null) {
    const { id, kind, size } = find(line.machine)
    const { at } = surfaces({ kind, size })[0]
    let failure: Stuck | null = null
    for (const [dx, dy, turn] of PLACES) {
      layout.inside = surfaces({ kind, size })[0].z
      layout.fixture = { to: id, x: at[0] + dx, y: at[1] + dy, turn }
      try {
        kit.acts = {}
        load(0)
        unload(0)
        failure = null
        break
      } catch (e) {
        if (!(e instanceof Stuck)) throw e
        failure ??= e
      }
    }
    if (failure) throw failure
  }
  const kinds: ActKind[] = line.machine === null ? ['move'] : ['load', 'unload']
  const numbers = Array.from({ length: line.machine === null ? kit.moves.lead + kit.moves.repeat : p.repeat + 1 }, (_, n) => n)
  const total = new Set(numbers.flatMap((n) => kinds.map((k) => keyOf(kit, k, n)))).size
  for (const n of numbers) {
    for (const kind of kinds) {
      try {
        act[kind](n)
      } catch (e) {
        if (e instanceof Stuck && p.spots > 1 && kind !== 'load') e.failure.why = `Place ${p.slot(n) + 1} of ${p.spots} on ${itemName(to)}: ${e.failure.why}`
        throw e
      }
      progress?.(Object.keys(kit.acts).length, total)
    }
  }
  return kit
}

/** Between the stations of the line, which is where the arm should face while it waits. */
function middleOf(items: readonly Item[], line: Line, mir: string | null): [number, number] {
  const at = [line.machine ?? line.to, mir ?? line.from].map((id) => items.find((i) => i.id === id)!)
  return [at[0].x * 0.8 + at[1].x * 0.2, at[0].y * 0.8 + at[1].y * 0.2]
}
/** Looks for a pose to wait in: hand down, facing the work, drawn in and up as far as needed. */
function waitingPose(model: RobotModel, face: [number, number], free: (q: number[]) => boolean): number[] | undefined {
  const ahead = Math.atan2(face[1], face[0])
  for (const height of [0.5, 0.65, 0.8, 0.35]) {
    for (const out of [0.55, 0.45, 0.35, 0.65]) {
      for (const turn of [0, 0.35, -0.35, 0.8, -0.8, 1.4, -1.4, Math.PI]) {
        const a = ahead + turn
        const quat = quatMul(quatFromAxisAngle([0, 0, 1], a), [1, 0, 0, 0])
        for (const q of solvePostures(model, model.ready, { pos: [Math.cos(a) * out, Math.sin(a) * out, height], quat }, 12)) if (free(q)) return q
      }
    }
  }
  return undefined
}

const halfWidth = (size: Item['size'], turn: number) => (turn % 180 === 0 ? size[1] : size[0]) / 2
const lastPose = (a: Act): number[] => armAt(a.plan, a.seconds).joints
