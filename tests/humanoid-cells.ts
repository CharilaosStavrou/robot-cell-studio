/** Cells with a humanoid, for the tests. */
import { kinds } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import type { Move } from '../src/cell/job.ts'
import type { PlanInput } from '../src/cell/planner.ts'
import { models } from '../src/robots/models.ts'

export const table = (n: number, x: number, y: number, size: Item['size'] = [1.2, 0.7, 0.75]): Item => ({ id: `table-${n}`, kind: 'table', x, y, z: 0, turn: 0, size })
export const pallet = (n: number, x: number, y: number): Item => ({ id: `pallet-${n}`, kind: 'pallet', x, y, z: 0, turn: 0, size: [...kinds.pallet.size] })
export const fence = (n: number, x: number, y: number, w: number, turn = 0): Item => ({ id: `fence-${n}`, kind: 'fence', x, y, z: 0, turn, size: [w, 0.05, 1.8] })
export const who = (kind: 'apollo' | 'g1', x: number, y: number, turn: number): Item => ({ id: `${kind}-1`, kind, x, y, z: 0, turn, size: [...kinds[kind].size] })
export const box = (n: number, x: number, y: number, z: number, size: Item['size'], weight: number, turn = 0): Item => ({ id: `box-${n}`, kind: 'box', x, y, z, turn, size, weight, make: 'carton' })
export const carton: Item['size'] = [0.4, 0.3, 0.25]
export const small: Item['size'] = [0.2, 0.08, 0.12]
export const cellOf = (items: Item[], moves: Move[], more: Partial<PlanInput> = {}): PlanInput => ({
  robot: 'ur10e', gripper: true, closed: false, joints: models.ur10e.ready.slice(), place: { x: 0, y: 0, turn: 0 }, items, moves, ...more,
})
const by = 'humanoid' as const

/** Apollo alone, from a table to a pallet. */
export const alone = cellOf([table(1, 3, 1.6), pallet(1, 3, -1.2), who('apollo', 4.6, 0, 180), box(1, 3, 1.4, 0.75, carton, 8)], [{ part: 'box-1', to: 'pallet-1', x: 0, y: 0.2, turn: 0, by }])
/** The same, to the middle of the pallet, 40 cm from its edges. */
export const inTheMiddle: PlanInput = { ...alone, moves: [{ ...alone.moves[0], y: 0 }] }
/** The G1 alone, from a table to another one and from a table to a pallet. */
export const tables = cellOf([table(1, 3, 1.6), table(2, 3, -1.4), who('g1', 4.6, 0, 180), box(1, 3, 1.4, 0.75, [0.3, 0.2, 0.2], 3)], [{ part: 'box-1', to: 'table-2', x: 0, y: 0.2, turn: 0, by }])
/** The G1 and the arm at the same time, at one table and apart. */
export const shared = cellOf(
  [table(1, 0.1, -0.95), table(2, 0.1, 0.9), pallet(1, 3, -2.4), who('g1', 2.2, -1.2, 180), box(1, -0.2, -1.12, 0.75, [0.3, 0.2, 0.2], 3), box(2, 0.1, -0.78, 0.75, small, 0.5), box(3, 0.4, -0.78, 0.75, small, 0.5)],
  [{ part: 'box-2', to: 'table-2', x: -0.2, y: -0.15, turn: 0 }, { part: 'box-3', to: 'table-2', x: 0.2, y: -0.15, turn: 0 }, { part: 'box-1', to: 'pallet-1', x: 0, y: 0.25, turn: 0, by }],
)
/** The G1 brings a box that the arm needs, while the arm does another one. */
export const handOver = cellOf(
  [table(1, 0.1, -0.95), table(3, 3.2, -2.2), table(2, 0.1, 0.9), who('g1', 1.6, -3.2, 90), box(1, 3.2, -2.42, 0.75, small, 0.5), box(2, 0.3, -0.8, 0.75, small, 0.5)],
  [{ part: 'box-1', to: 'table-1', x: -0.1, y: -0.2, turn: 0, by }, { part: 'box-2', to: 'table-2', x: 0.3, y: -0.15, turn: 0 }, { part: 'box-1', to: 'table-2', x: -0.1, y: -0.15, turn: 0 }],
)
/** Both put boxes on the same small table at the same time, so one has to wait for the other. */
export const meeting = cellOf(
  [table(1, 0.1, -0.85), table(2, 0.1, 0.9, [1.2, 0.6, 0.75]), table(3, 3.4, 1.6), who('g1', 3.6, 0.2, 180), box(1, 3.4, 1.38, 0.75, [0.3, 0.2, 0.2], 2), ...[0, 1, 2, 3, 4].map((i) => box(i + 2, -0.35 + i * 0.22, -0.65, 0.75, small, 0.5))],
  [...[0, 1, 2, 3, 4].map((i) => ({ part: `box-${i + 2}`, to: 'table-2', x: -0.45 + i * 0.22, y: -0.02, turn: 0 as const })), { part: 'box-1', to: 'table-2', x: 0, y: 0.17, turn: 0, by }],
)
/** The MiR250 drives through the cell while Apollo carries a box across its way. */
export const withMobile = cellOf(
  [table(2, 4.3, 1.6), { id: 'mir-1', kind: 'mir', x: 8, y: -0.4, z: 0, turn: 180, size: [...kinds.mir.size] }, who('apollo', 6.2, 0.6, 180), pallet(1, 4.3, -2.4), box(2, 4.3, 1.4, 0.75, carton, 8)],
  [{ part: 'box-2', to: 'pallet-1', x: 0, y: 0.2, turn: 0, by }],
  { route: { points: [{ id: 'p1', x: 7, y: -0.4, stop: { kind: 'wait', seconds: 12 } }, { id: 'p2', x: 1.5, y: -0.4 }] } },
)
/** The arm loads the MiR250, and Apollo works at the other end of the cell. */
export const loading = cellOf(
  [
    table(1, 0.35, 0.85), table(2, 4.3, 3), { id: 'mir-1', kind: 'mir', x: 3.9, y: -1, z: 0, turn: 180, size: [...kinds.mir.size] }, who('apollo', 5.6, 1.6, 180),
    box(1, 0.1, 0.7, 0.75, [0.12, 0.08, 0.06], 4.5), pallet(1, 6.5, 0.2), box(2, 4.3, 2.85, 0.75, carton, 8),
  ],
  [{ part: 'box-1', to: 'mir-1', x: 0.2, y: 0, turn: 90, at: 'p1' }, { part: 'box-2', to: 'pallet-1', x: 0, y: 0.2, turn: 0, by }],
  { route: { points: [{ id: 'p1', x: 0.35, y: -1, stop: { kind: 'load', seconds: 5, marker: true } }, { id: 'p2', x: 7, y: -1.6, stop: { kind: 'unload', seconds: 5 } }] } },
)
