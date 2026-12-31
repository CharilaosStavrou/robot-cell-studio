/** The fixed layout that shows how a humanoid moves, before there is a planner for any cell. */
import type { Item } from '../cell/items.ts'
import type { Spot } from './gait.ts'
import type { CarryInput } from './task.ts'

const carton: Item = { id: 'box-1', kind: 'box', x: 3, y: 0.86, z: 0.75, turn: 0, size: [0.4, 0.3, 0.25], weight: 8, make: 'carton' }
const items: Item[] = [
  { id: 'table-1', kind: 'table', x: 3, y: 1.0, z: 0, turn: 0, size: [1.2, 0.7, 0.75] },
  { id: 'pallet-1', kind: 'pallet', x: 0.8, y: 1.0, z: 0, turn: 0, size: [1.2, 0.8, 0.144] },
  carton,
]
export const sliceInput: CarryInput = {
  robot: 'apollo',
  start: { x: 0, y: -0.1, a: 0 },
  items,
  stand: null,
  box: 'box-1',
  goal: { ...carton, x: 0.8, y: 0.78, z: 0.144 },
  onto: 'pallet-1',
  ways: [[], []],
}
/** Where the G1 stands and watches. */
export const watcher: Spot = { x: -0.35, y: 1.05, a: -0.45 }
