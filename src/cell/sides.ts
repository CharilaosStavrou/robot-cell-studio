/** The cell of each side of a comparison. It is known before anything is planned, so it stands apart from the planning. */
import { models } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { LineInput } from './acts.ts'
import type { Cell } from './file.ts'
import { swapped } from './humanoid.ts'
import { humanoidOf, isHumanoid, newItem, weightOf } from './items.ts'
import type { Item, Kind } from './items.ts'
import { itemsAfter } from './job.ts'
import type { Line } from './line.ts'
import { lineInputOf } from './stored.ts'

/** What is compared: the production run when there is one, or else the taught task. */
export type Job = 'line' | 'task'
/** Who can be asked: an arm, or for production a humanoid too. */
export type Doer = RobotId | HumanoidId
export const isWalker = (who: Doer): who is HumanoidId => isHumanoid(who as Kind)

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
