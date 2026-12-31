/** One task, tried with one arm: how long it takes, and how much load and reach are left over. */
import { toolPose } from '../kinematics/fk.ts'
import { solveTarget } from '../kinematics/ik.ts'
import { armModel, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { planLine } from './acts.ts'
import type { Kit } from './acts.ts'
import type { Cell } from './file.ts'
import { weightOf } from './items.ts'
import type { Item } from './items.ts'
import { checkPart } from './load.ts'
import type { Plan } from './planner.ts'
import { light, resultOf } from './runLine.ts'
import { planTask } from './shift.ts'
import { lineInputOf, planInputOf } from './stored.ts'

/** What is compared: the production run when there is one, or else the taught task. */
export type Job = 'line' | 'task'
export interface CompareJob {
  cell: Cell
  robot: RobotId
  job: Job
  /** What the app has already worked out for the arm in the cell. */
  known?: { plan?: Plan; kit?: Kit }
}
export interface Side {
  robot: RobotId
  /** The cell with this arm in it. */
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
}

export const withArm = (cell: Cell, robot: RobotId): Cell =>
  robot === cell.robot.model ? cell : { ...cell, robot: { ...cell.robot, model: robot, joints: [...models[robot].ready] } }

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
  const cell = withArm(task.cell, task.robot)
  const { side, wait } = tryArm(cell, task)
  if (!wait) return side
  // Another arm starts in a pose of its own. When that is in the way of something, it waits in the free pose the planner found.
  const other = { ...cell, robot: { ...cell.robot, joints: wait } }
  const again = tryArm(other, task).side
  return again.why ? side : again
}

function tryArm(cell: Cell, { robot, job, known }: CompareJob): { side: Side; wait?: number[] } {
  const [part] = partsOf(cell, job)
  const check = part ? checkPart(part, robot, cell.robot.gripper, cell.robot.hand) : null
  const side: Side = { robot, cell, why: null, plan: null, kit: null, cycle: null, perHour: null, load: check?.load ?? null, payload: check?.payload ?? null, reach: null }
  if (job === 'line') {
    const input = lineInputOf(cell)
    const r = known?.kit ? { ok: true as const, kit: known.kit } : input && planLine(input)
    if (!r?.ok) return { side: { ...side, why: r?.why ?? 'There is no production in this cell.' }, wait: r?.joints }
    const kit = light(r.kit)
    const { outcome } = resultOf(kit).result
    return { side: { ...side, kit, cycle: outcome.cycle, perHour: outcome.perHour, reach: reachMargin(robot, cell.robot.gripper, Object.values(kit.acts).map((a) => a.plan), cell.robot.hand) } }
  }
  const input = planInputOf(cell)
  const r = known?.plan ? { ok: true as const, plan: known.plan } : input && planTask(input)
  if (!r?.ok) return { side: { ...side, why: r?.why ?? 'There is no task in this cell.' }, wait: r?.joints }
  const { plan } = r
  const count = plan.loads.length
  return { side: { ...side, plan, cycle: count ? plan.seconds / count : null, perHour: count ? (count * 3600) / plan.seconds : null, reach: reachMargin(robot, cell.robot.gripper, [plan], cell.robot.hand) } }
}
