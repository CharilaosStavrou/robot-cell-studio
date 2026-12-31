/** Fixed jobs for the tests of the humanoids. */
import type { Item } from '../src/cell/items.ts'
import { sliceInput } from '../src/humanoid/slice.ts'
import type { CarryInput } from '../src/humanoid/task.ts'

const heavy = <T extends Item>(i: T): T => ({ ...i, weight: 25 })
const table = (n: number, x: number): Item => ({ id: `table-${n}`, kind: 'table', x, y: 1, z: 0, turn: 0, size: [1.2, 0.7, 0.75] })
const small: Item = { id: 'box-1', kind: 'box', x: 2.4, y: 0.78, z: 0.75, turn: 0, size: [0.3, 0.2, 0.2], weight: 3, make: 'carton' }

export const jobs: { name: string; input: CarryInput; far: number }[] = [
  { name: 'Apollo, 8 kg from a table to a pallet', input: sliceInput, far: 2.95 },
  {
    name: 'Apollo, 25 kg from a table to a pallet', far: 2.95,
    input: { ...sliceInput, items: sliceInput.items.map((i) => (i.kind === 'box' ? heavy(i) : i)), goal: heavy(sliceInput.goal) },
  },
  {
    name: 'G1, 3 kg from a table to a table', far: 2.35,
    input: { robot: 'g1', start: { x: 0, y: -0.3, a: 0 }, items: [table(1, 2.4), table(2, 0.6), small], stand: null, box: 'box-1', goal: { ...small, x: 0.6 }, onto: 'table-2', ways: [[], []] },
  },
]
