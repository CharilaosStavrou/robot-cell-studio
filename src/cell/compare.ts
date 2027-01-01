/** One job, tried with one robot: how long it takes, and how much load and reach are left over. */
import { armSolids, solid } from '../collision/arm.ts'
import { toolPose } from '../kinematics/fk.ts'
import { solveTarget } from '../kinematics/ik.ts'
import { add, rotate } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { armModel, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { planLine } from './acts.ts'
import type { Kit, LineInput } from './acts.ts'
import { STAND_HEIGHT, loadCorners, standSolids } from './check.ts'
import { Cover, EVERY } from './cover.ts'
import type { Cell } from './file.ts'
import { swapped } from './humanoid.ts'
import { humanoidOf, isHumanoid, newItem, toCell, weightOf } from './items.ts'
import type { Item, Kind } from './items.ts'
import { itemsAfter } from './job.ts'
import type { Line } from './line.ts'
import { checkPart } from './load.ts'
import { frameAt } from './planner.ts'
import type { Plan } from './planner.ts'
import { light, resultOf } from './runLine.ts'
import { planTask } from './shift.ts'
import { lineInputOf, planInputOf } from './stored.ts'

/** What is compared: the production run when there is one, or else the taught task. */
export type Job = 'line' | 'task'
/** Who can be asked: an arm, or for production a humanoid too. */
export type Doer = RobotId | HumanoidId
export const isWalker = (who: Doer): who is HumanoidId => isHumanoid(who as Kind)
export interface CompareJob {
  /** The cell as it is, with everybody in it. */
  cell: Cell
  robot: Doer
  job: Job
  /** One of the two is a humanoid. Then both use the same places, with room for hands between the boxes. */
  mixed?: boolean
  /** What the app has already worked out for the arm in the cell. */
  known?: { plan?: Plan; kit?: Kit }
}
export interface Side {
  robot: Doer
  /** The cell with only this robot in it. */
  cell: Cell
  why: string | null
  plan: Plan | null
  kit: Kit | null
  /** Seconds for one part. */
  cycle: number | null
  perHour: number | null
  /** Kilograms: the heaviest part with the gripper, and what the maker allows. */
  load: number | null
  payload: number | null
  /** Millimetres the farthest place of the task could still move away from the arm. */
  reach: number | null
  /** Square metres of floor that body and box cover. Only when a humanoid is compared. */
  area: number | null
  /** What the comparison has put into the cell for a humanoid, because it was not there. */
  added?: ('humanoid' | 'battery')[]
}
/** What the worker of one side says. */
export type SideMessage = { kind: 'progress'; share: number } | { kind: 'side'; side: Side }

export const withArm = (cell: Cell, robot: RobotId): Cell =>
  robot === cell.robot.model ? cell : { ...cell, robot: { ...cell.robot, model: robot, joints: [...models[robot].ready] } }

/** What belongs to a humanoid is taken out: itself, its station, and its part of a taught task, which counts as done. */
export function armsPart(cell: Cell): Cell {
  const moves = cell.job?.moves ?? []
  const walks = moves.filter((m) => m.by)
  const items = walks.length ? itemsAfter(cell.items, walks) : cell.items
  const left = items.filter((i) => !isHumanoid(i.kind) && i.kind !== 'battery')
  const { by, power: _, ...line } = cell.line ?? ({} as Line)
  // The same object when there is nothing to take out, so that what is known about it still counts.
  if (left.length === cell.items.length && !walks.length && !by) return cell
  return { ...cell, items: left, ...(cell.line && { line }), ...(walks.length && { job: { moves: moves.filter((m) => !m.by) } }) }
}
/**
 * The cell for one side: only the robot that does the job stands in it. Everything else is the
 * same on both sides, and next to a humanoid an arm uses the same places for the boxes.
 */
export function sideCell(cell: Cell, who: Doer, mixed: boolean): Cell {
  if (!isWalker(who)) {
    const own = withArm(armsPart(cell), who)
    return mixed && own.line ? { ...own, line: { ...own.line, hands: true } } : own
  }
  const { line } = cell
  const items = humanoidOf(cell.items) ? swapped(cell.items, who) : [...cell.items, newItem(who, cell.items, 0, 0)]
  return { ...cell, items, ...(line && { line: { ...line, by: 'humanoid' } }) }
}
/** What the production of one side is planned from. It is the fingerprint of a stored side as well. */
export function sideInput(cell: Cell, who: Doer, mixed: boolean): LineInput | null {
  const input = lineInputOf(sideCell(cell, who, mixed))
  return input && isWalker(who) ? { ...input, alone: true, ...(!humanoidOf(cell.items) && { anywhere: true }) } : input
}

/** The parts of the job, the heaviest first. */
export function partsOf(cell: Cell, job: Job): Pick<Item, 'size' | 'weight'>[] {
  const ids = new Set(cell.job?.moves.map((m) => m.part))
  const parts = job === 'line' && cell.line ? [cell.line.part] : cell.items.filter((i) => ids.has(i.id))
  return [...parts].sort((a, b) => weightOf(b) - weightOf(a))
}

const STEP = 0.01
const FAR = 1.5
/**
 * How much farther out the arm could still reach, straight away from its base and with the
 * gripper pointing down as in the task. It is tried with the real joints and their limits, at
 * every place where the task takes or puts a part. The smallest value counts.
 */
export function reachMargin(robot: RobotId, gripper: boolean, plans: readonly Pick<Plan, 'steps'>[], hand?: Hand): number | null {
  const model = armModel(robot, gripper, hand)
  const seen = new Set<string>()
  let least: number | null = null
  for (const { kind, legs } of plans.flatMap((p) => p.steps)) {
    if (kind !== 'approach' && kind !== 'place') continue
    const start = legs.findLast((l) => l.track)?.track?.q.at(-1)
    if (!start) continue
    const { pos, quat } = toolPose(model, start)
    const key = [...pos, ...quat].map((v) => v.toFixed(2)).join()
    if (seen.has(key)) continue
    seen.add(key)
    const away = Math.hypot(pos[0], pos[1])
    if (away < 1e-3) continue
    let joints = start
    let room = 0
    while (room < FAR && (least === null || room < least)) {
      const k = (away + room + STEP) / away
      const next = solveTarget(model, joints, { pos: [pos[0] * k, pos[1] * k, pos[2]], quat })
      if (next.status !== 'ok') break
      joints = next.q
      room += STEP
    }
    least = Math.min(least ?? Infinity, room)
  }
  return least === null ? null : Math.round(least * 1000)
}

export function compareSide(task: CompareJob): Side {
  const { robot, mixed = false } = task
  if (isWalker(robot)) throw new Error('A humanoid is planned by compareWalker')
  const cell = sideCell(task.cell, robot, mixed)
  const { side, wait } = tryArm(cell, robot, task)
  if (!wait) return side
  // Another arm starts in a pose of its own. When that is in the way of something, it waits in the free pose the planner found.
  const other = { ...cell, robot: { ...cell.robot, joints: wait } }
  return tryArm(other, robot, task).side
}

function tryArm(cell: Cell, robot: RobotId, { job, known, mixed }: CompareJob): { side: Side; wait?: number[] } {
  const [part] = partsOf(cell, job)
  const check = part ? checkPart(part, robot, cell.robot.gripper, cell.robot.hand) : null
  const side: Side = { robot, cell, why: null, plan: null, kit: null, cycle: null, perHour: null, load: check?.load ?? null, payload: check?.payload ?? null, reach: null, area: null }
  if (job === 'line') {
    if (mixed && cell.items.find((i) => i.id === cell.line?.from)?.kind === 'table') {
      return { side: { ...side, why: 'In production this app lets an arm take its parts from a conveyor or from the MiR250, not from a table. Let the boxes come on a conveyor to compare both.' } }
    }
    const input = lineInputOf(cell)
    const r = known?.kit ? { ok: true as const, kit: known.kit } : input && planLine(input)
    if (!r?.ok) return { side: { ...side, why: r?.why ?? 'There is no production in this cell.' }, wait: r?.joints }
    const kit = light(r.kit)
    const { outcome } = resultOf(kit).result
    return { side: { ...side, kit, cycle: outcome.cycle, perHour: outcome.perHour, reach: reachMargin(robot, cell.robot.gripper, Object.values(kit.acts).map((a) => a.plan), cell.robot.hand), area: mixed ? armArea(cell, kit) : null } }
  }
  const input = planInputOf(cell)
  const r = known?.plan ? { ok: true as const, plan: known.plan } : input && planTask(input)
  if (!r?.ok) return { side: { ...side, why: r?.why ?? 'There is no task in this cell.' }, wait: r?.joints }
  const { plan } = r
  const count = plan.loads.length
  return { side: { ...side, plan, cycle: count ? plan.seconds / count : null, perHour: count ? (count * 3600) / plan.seconds : null, reach: reachMargin(robot, cell.robot.gripper, [plan], cell.robot.hand) } }
}

/** The floor that the stand, the arm and its box cover, seen from above. */
export function armArea({ robot, line }: Cell, kit: Kit): number {
  const place = { x: robot.x, y: robot.y, turn: robot.turn }
  const cover = new Cover()
  cover.add(standSolids(place))
  const corners = loadCorners(line!.part.size)
  for (const { plan } of Object.values(kit.acts)) {
    const count = Math.ceil(plan.seconds / EVERY)
    for (let i = 0; i <= count; i++) {
      const { joints, grip, held } = frameAt(plan, Math.min(plan.seconds, i * EVERY))
      const { links, gripper } = armSolids(models[robot.model], joints, robot.gripper ? grip : null, robot.hand)
      cover.add([...links.flat(), ...gripper].map((s) => solid(s.points.map((p): Vec3 => [...toCell(place, p[0], p[1]), p[2] + STAND_HEIGHT]))))
      if (held) cover.add([solid(corners.map((c) => add(held.pos, rotate(held.quat, c))))])
    }
  }
  return cover.area
}
