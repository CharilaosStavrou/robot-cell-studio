/**
 * Plans of the ready-made examples, made in advance, so that an example opens at once.
 *
 * Each file says exactly which cell it belongs to. As soon as anything in the cell differs, the
 * app plans as usual. `npm run examples:plan` writes the files, and a test plans every example
 * again and fails when a stored plan is not what the planner makes of the cell today.
 */
import type { Kit, LineInput } from './acts.ts'
import type { Side } from './compare.ts'
import type { Cell } from './file.ts'
import type { Line } from './line.ts'
import type { Plan, PlanInput } from './planner.ts'
import type { WhatKey } from './runLine.ts'
import { hasWork } from './shift.ts'

/** What one file holds: the plan of the taught task, the movements of the line, or both, and both sides of a comparison with a humanoid. */
export interface Stored {
  task?: { key: string; plan: Plan }
  line?: { key: string; kit: Kit }
  sides?: { key: string; side: StoredSide }[]
}
/** The cell of a side follows from the cell of the example. */
export type StoredSide = Omit<Side, 'cell'>

const common = ({ robot, items, route }: Cell) => ({
  robot: robot.model, gripper: robot.gripper, ...(robot.hand && { hand: robot.hand }), joints: robot.joints, place: { x: robot.x, y: robot.y, turn: robot.turn }, items, ...(route && { route }),
})
export function planInputOf(cell: Cell): PlanInput | null {
  const input = { ...common(cell), closed: cell.robot.closed, moves: cell.job?.moves ?? [] }
  return hasWork(input) ? input : null
}
export const lineInputOf = (cell: Cell): LineInput | null => (cell.line ? { ...common(cell), line: cell.line } : null)

/** The same text for the same content, whatever order it was put together in. */
const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join()}]`
  : typeof v === 'object' && v !== null
    ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${canonical(x)}`).join()}}`
    : JSON.stringify(v) ?? 'null'
/** A short fingerprint of what a plan was made from. */
export function keyOf(input: PlanInput | LineInput): string {
  const text = canonical(input)
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  return `${text.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`
}

/**
 * A fingerprint of what the movements of a line depend on. How often parts come, how long the
 * machine works, batteries, breakdowns and the length of the shift change no movement. So a cell in
 * which only such a number is another one still finds its movements.
 */
export function movesKeyOf({ line: { by, hands, from, machine, to, part, stack, pace, trip }, ...cell }: LineInput): string {
  return keyOf({ ...cell, line: { by, hands, from, machine, to, part, stack, pace, trip: { count: trip.count } } } as LineInput)
}
/** A "what if" about one of these changes no movement either. */
export const SAME_MOVES: readonly WhatKey[] = ['machining', 'interval', 'swap', 'count', 'way', 'between', 'repair']
/** The same movements in a line with other numbers of that kind. */
export const relined = (kit: Kit, line: Line): Kit => ({ ...kit, layout: { ...kit.layout, line } })

/** Six digits are a thousandth of a millimetre at the tool, and a third of the size. */
export const writeStored = (stored: Stored) => JSON.stringify(stored, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v))
