/**
 * The walks of a humanoid in a production line. It waits at one spot in front of the boxes. From
 * there it takes a box to its place and comes back, so there is one walk for each place on the
 * pallet, and each is planned once. The walks to the battery station and back begin there too.
 * Every walk is planned like a taught job, with everything in the way that can be there by then:
 * the boxes that wait on the belt, the ones that are on the pallet already, and the arm that stands still.
 */
import { PART, other, partAt, pileOn, plain, rowOn, spaceOver, stackOf } from '../cell/acts.ts'
import type { Kit, Layout, LineInput, WalkAct } from '../cell/acts.ts'
import { itemsOverlap, overlapsRobot } from '../cell/check.ts'
import { placedPart } from '../cell/fit.ts'
import { gridMoves, gridRoom } from '../cell/job.ts'
import { halfExtent, humanoidOf, itemName, newItem, surfaces, toCell, toItem } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { WALK_GAP, beltLength, lineBase, lineProblem, stopOn } from '../cell/line.ts'
import type { Spot as Place2 } from '../cell/line.ts'
import type { Failure } from '../cell/planner.ts'
import { Stuck } from '../cell/shift.ts'
import { toRad } from '../kinematics/math.ts'
import { WALK_SPEED, humanoidCatalog } from '../robots/humanoidCatalog.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { Point2 } from './body.ts'
import { CLEARANCE, postsOf, thingsOf } from './check.ts'
import type { StillArm } from './check.ts'
import { carryPlan } from './crew.ts'
import type { Hints } from './crew.ts'
import type { Spot } from './gait.ts'
import { Lookout } from './lookout.ts'
import { manners, poseAt } from './plan.ts'
import type { HumanoidPlan, Stage } from './plan.ts'
import { loadAt, planWalk, reachesUpTo, waitFor, wrongBox } from './task.ts'
import type { CarryResult } from './task.ts'
import { groundOf, roomAt } from './way.ts'

/** Seconds between two looks for the moment when it is out of the way of the next box. */
const STEP = 0.05

export function planWalkerLine(input: LineInput, progress?: (done: number, of: number) => void): { ok: true; kit: Kit } | Failure {
  // Times, batteries and the length of the shift change no walk, so then nothing is planned again.
  const { line, route: _, ...cell } = input
  const key = JSON.stringify([cell, line.by, line.from, line.machine, line.to, line.part, line.stack])
  let found = kept.get(key)
  if (!found) {
    try {
      found = { ok: true, kit: build(input, progress) }
    } catch (e) {
      if (!(e instanceof Stuck)) throw e
      found = { ...e.failure, why: plain(e.failure.why) }
    }
    if (kept.size >= 6) kept.delete(kept.keys().next().value!)
    kept.set(key, found)
  }
  return found.ok ? { ok: true, kit: { ...found.kit, layout: { ...found.kit.layout, line } } } : found
}
const kept = new Map<string, { ok: true; kit: Kit } | Failure>()

/** In front of the station, with room to turn around. It looks at the station there. */
export function atStation(station: Item, robot: HumanoidId): Spot {
  const [x, y] = toCell(station, 0, -(station.size[1] / 2 + manners[robot].girth.round + 0.03))
  return { x, y, a: toRad(station.turn + 90) }
}

function build(input: LineInput, progress?: (done: number, of: number) => void): Kit {
  const { place, line, joints } = input
  const wrong = lineProblem(line, input.items, input.route)
  if (wrong) throw new Stuck('empty', wrong.why, { blocker: wrong.blocker })
  const me = humanoidOf(input.items)!
  const robot = me.kind
  const speed = me.pace ?? WALK_SPEED.usual
  const { name } = humanoidCatalog[robot]
  const { part } = line
  const base = lineBase(line, input.items, place)
  const find = (id: string) => base.find((i) => i.id === id)!
  const [from, to] = [find(line.from), find(line.to)]
  const home: Spot = { x: me.x, y: me.y, a: toRad(me.turn) }
  const arm: StillArm = { model: input.robot, gripper: input.gripper, joints, ...(input.hand && { hand: input.hand }) }
  const long = beltLength(part, line.by)

  const stack: Place2[] = []
  if (to.kind !== 'conveyor') {
    const room = gridRoom(part, to, 0, 'humanoid')
    const [columns, rows] = [Math.min(room.columns, line.stack.columns), Math.min(room.rows, line.stack.rows)]
    const parts = Array.from({ length: columns * rows }, (_, i): Item => ({ id: other(i), kind: 'box', x: 0, y: 0, z: 0, turn: 0, ...part }))
    // One row alone would be in the middle, which is far from every edge. So it stands at the edge on the side of the boxes.
    const { at, half } = surfaces(to)[0]
    const side = toItem(to, from.x, from.y)[1] < 0 ? -1 : 1
    const edge = Math.round((at[1] + side * Math.max(0, half[1] - part.size[1] / 2 - 0.03)) * 1e4) / 1e4
    // The places farthest from the boxes come first, so that it does not have to reach over what is there.
    const layer = gridMoves(parts, to, { columns, rows }, { x: from.x, y: from.y, turn: 0 }, [], 0, 'humanoid').map(({ x, y, turn }) => ({ to: to.id, x, y: rows > 1 ? y : edge, turn }))
    stack.push(...stackOf(layer, line.stack.layers))
  }
  const drop = to.kind === 'conveyor' ? stopOn(line, to, place) : null
  const count = stack.length || 1
  const pitch = long + WALK_GAP
  const layoutFor = (pick: Place2): Layout => ({
    line, place, base, pick, fixture: null, inside: 0, drop, stack, piled: [], top: [], count: 1, pitch, mobile: null,
    room: from.kind === 'conveyor' ? Math.max(1, Math.floor((pick.x + from.size[0] / 2 - long / 2) / pitch + 1e-6) + 1) : 1,
  })

  const total = count + 1
  const shared = { robot, speed, stand: place, arm }
  const without = (items: Item[]) => items.filter((i) => i.id !== me.id)
  const hints: Hints = new Map()
  const words = (place: number, r: Exclude<CarryResult, { ok: true }>, world: Item[]) =>
    new Stuck(r.cause, count > 1 ? `Place ${place + 1} of ${count} on ${itemName(to)}: ${r.why}` : r.why, { ...(r.end && { end: r.end }), blocker: r.blocker, world, place })

  /** The first box. It settles from which edge of a table boxes are taken. */
  const start = (): { layout: Layout; wait: Spot } => {
    let failed: Stuck | null = null
    for (const { pick, a } of picksFor(line, from, part, place, home)) {
      const layout = layoutFor(pick)
      const { world, goal, onto } = job(layout, 0)
      const box = world.find((i) => i.id === PART)!
      const wait = waitFor(robot, box, a, groundOf(without(world).filter((i) => i !== box), place, postsOf(place, arm)))
      const r = carryPlan({ ...shared, start: wait, back: wait, facing: a, items: without(world), box: PART, goal, onto }, hints, (share) => progress?.(share, total))
      if (r.ok) return { layout, wait }
      failed ??= words(0, r, world)
      // Only for a place in front of another edge of a table is it worth another try.
      if (r.cause !== 'room' && r.cause !== 'way' && r.cause !== 'tight') break
    }
    throw failed!
  }
  /** What stands where once a number of boxes are on the pallet: the next one is there, and the belt is full. */
  const worldAt = (layout: Layout, n: number): Item[] => {
    const pick = layout.pick!
    const queue = from.kind === 'conveyor' ? rowOn(layout, from, pick, -1, 1, 600) : []
    return [...base, partAt(layout, base, pick, PART), ...queue, ...pileOn(layout, stack, Array.from({ length: n }, (_, i) => i))]
  }
  /** The box for one place, and where it goes. */
  const job = (layout: Layout, n: number) => {
    const box = partAt(layout, base, layout.pick!, PART)
    const world = worldAt(layout, n)
    const spot = drop ?? stack[n]
    const on = world.find((i) => i.id === spot.to)!
    return { world, box: PART, goal: placedPart(box, on, spot.x, spot.y, spot.turn), onto: on.id }
  }

  // What can be said without planning a walk comes first: the box itself, and how high the pile gets.
  const sample: Item = { id: PART, kind: 'box', x: 0, y: 0, z: 0, turn: 0, ...part }
  const no = wrongBox(robot, sample)
  if (no) throw new Stuck(no.cause, no.why)
  const each = stack.length / line.stack.layers
  for (let l = 1; stack.length && l < line.stack.layers; l++) {
    const z = to.z + to.size[2] + l * part.size[2]
    if (!reachesUpTo(robot, sample, z, speed)) throw new Stuck('height', `Layer ${l + 1} on ${itemName(to)} begins ${Math.round(z * 1000)} mm above the floor. That is too high for ${name} with this box.`, { place: l * each })
  }
  const { layout, wait } = start()
  layout.piled = pileOn(layout, stack, stack.map((_, i) => i))
  const kit: Kit = { layout, acts: {}, moves: { lead: 0, repeat: count }, rest: joints, walker: { id: me.id, robot, come: null, acts: {}, trip: null, offer: null } }
  const walker = kit.walker!
  for (let n = 0; n < count; n++) {
    const { world, box, goal, onto } = job(layout, n)
    const r = carryPlan({ ...shared, start: wait, back: wait, facing: wait.a, items: without(world), box, goal, onto }, hints, (share) => progress?.(n + share, total))
    if (!r.ok) throw words(n, r, world)
    walker.acts[`move ${n}`] = withMarks(r.plan, robot, thingsOf([spaceFor(from, layout.pick!, -1, part, long)], null), drop && thingsOf([spaceFor(to, drop, 1, part, long)], null))
    progress?.(1 + n, total)
  }

  // Walks without a box, past everything that can stand there.
  const full = without(worldAt(layout, stack.length))
  const walk = (a: Spot, b: Spot, items = full) => planWalk({ ...shared, start: a, items }, b)
  if (Math.hypot(home.x - wait.x, home.y - wait.y) > 1e-3 || Math.abs(Math.sin((home.a - wait.a) / 2)) > 1e-3) {
    walker.come = walk(home, wait)
    if (!walker.come) throw new Stuck('way', `${name} finds no free way from where it stands to where it waits for the boxes.`)
  }
  const station = base.find((i) => i.kind === 'battery')
  if (station) {
    const at = atStation(station, robot)
    const [there, back] = [walk(wait, at), walk(at, wait)]
    if (!there || !back) throw new Stuck('way', `${name} finds no free way to the ${itemName(station)} and back. It stands in front of it to change its battery, and needs about ${Math.round((manners[robot].girth.round * 2 + 0.05) * 10) * 100} mm of free floor there.`, { blocker: station.id })
    walker.trip = { there, back }
  } else walker.offer = freePlace(base, place, robot, wait, Math.max(...part.size.slice(0, 2)), Object.values(walker.acts), walk, full)
  progress?.(total, total)
  return kit
}

/** Where boxes are taken from, and which way it looks then: the end of a belt, or a place at an edge of a table, the edge that is nearest to the humanoid first. */
function picksFor(line: LineInput['line'], from: Item, part: LineInput['line']['part'], place: LineInput['place'], home: Spot): { pick: Place2; a: number }[] {
  if (from.kind === 'conveyor') return [{ pick: stopOn(line, from, place), a: toRad(from.turn + 180) }]
  const { at, half } = surfaces(from)[0]
  const [hx, hy] = toItem(from, home.x, home.y)
  const own = halfExtent(0, part.size[0], part.size[1])
  const inside = (v: number, k: 0 | 1) => Math.min(Math.max(0, half[k] - own[k] - 0.03), Math.max(-Math.max(0, half[k] - own[k] - 0.03), v))
  const edges = ([[0, 1], [0, -1], [1, 0], [-1, 0]] as Point2[]).map(([a, b]) => {
    const spot = { to: from.id, x: Math.round((at[0] + inside(a * 9, 0)) * 1000) / 1000, y: Math.round((at[1] + inside(b * 9, 1)) * 1000) / 1000, turn: 0 }
    return { pick: spot, a: toRad(from.turn) + Math.atan2(-b, -a), away: Math.hypot(at[0] + a * half[0] - hx, at[1] + b * half[1] - hy) }
  })
  return edges.sort((a, b) => Math.round((a.away - b.away) * 1e6))
}

/** The space that the next box needs before it may come: all of the belt before the spot, or the spot itself on a table. */
function spaceFor(on: Item, spot: Place2, way: 1 | -1, part: LineInput['line']['part'], long: number): Item {
  if (on.kind === 'conveyor') return spaceOver(on, spot, way, part, long)
  const [x, y] = toCell(on, spot.x, spot.y)
  return { id: on.id, kind: 'box', x, y, z: on.z + surfaces(on)[0].z, turn: on.turn + spot.turn, size: part.size }
}

/** When the box is taken and put down, and from when on it is clear of where the next one comes and of where this one goes on. */
function withMarks(walk: HumanoidPlan, robot: HumanoidId, inFront: ReturnType<typeof thingsOf>, behind: ReturnType<typeof thingsOf> | null): WalkAct {
  const of = (kind: Stage) => {
    const { start, seconds } = walk.stages.find((s) => s.kind === kind)!
    return [start, start + seconds]
  }
  /** The first moment after `since` from which on it stays out of a space. */
  const free = (space: ReturnType<typeof thingsOf>, since: number): number => {
    const lookout = new Lookout(robot, space)
    for (let t = walk.seconds; t > since; t -= STEP) {
      const m = poseAt(walk, t)
      const hit = lookout.look(m, loadAt(walk, m, t), NOBODY, 0, 0.15, CLEARANCE)
      if (hit?.what === 'thing' || hit?.what === 'box-thing') return Math.min(walk.seconds, t + STEP)
    }
    return since
  }
  const [taken, lifted] = of('lift')
  const [placing] = of('lower')
  const put = of('release')[1]
  return { walk, seconds: walk.seconds, taken, lifted, clear: free(inFront, lifted), placing, put, gone: behind ? free(behind, put) : put, crosses: false }
}
const NOBODY: ReadonlySet<string> = new Set()

/** A free place for a battery station near where it waits, out of the way of its walks, with a free way there and back. */
function freePlace(base: Item[], place: LineInput['place'], robot: HumanoidId, wait: Spot, wide: number, acts: WalkAct[], walk: (a: Spot, b: Spot, items: Item[]) => HumanoidPlan | null, full: Item[]): Item | null {
  const steps = acts.flatMap((a) => a.walk.steps.map((s): Point2 => [s.to.x, s.to.y]))
  const round = manners[robot].girth.round
  let tries = 0
  for (const far of [1.4, 1.8, 2.2, 2.8, 3.4]) {
    for (let k = 0; k < 16; k++) {
      // Behind it first, because the boxes are in front.
      const a = wait.a + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8)
      const at = [wait.x + Math.cos(a) * far, wait.y + Math.sin(a) * far].map((v) => Math.round(v * 20) / 20)
      // Its front looks to where the humanoid waits, square to the cell.
      const turn = Math.round(((Math.atan2(wait.y - at[1], wait.x - at[0]) * 180) / Math.PI + 90) / 90) * 90
      const station: Item = { ...newItem('battery', base, at[0], at[1]), turn: turn > 180 ? turn - 360 : turn }
      if (overlapsRobot(station, place) || full.some((i) => itemsOverlap(station, i))) continue
      const ground = groundOf([station], null)
      if (steps.some((p) => roomAt(ground, ...p) < round + wide)) continue
      if (++tries > 12) return null
      const spot = atStation(station, robot)
      if (walk(wait, spot, [...full, station]) && walk(spot, wait, [...full, station])) return station
    }
  }
  return null
}
