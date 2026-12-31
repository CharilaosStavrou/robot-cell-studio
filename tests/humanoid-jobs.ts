/** Fixed jobs for the tests of the humanoids. */
import type { Item } from '../src/cell/items.ts'
import type { CarryInput } from '../src/humanoid/task.ts'

const table = (n: number, x: number, y = 1, size: Item['size'] = [1.2, 0.7, 0.75]): Item => ({ id: `table-${n}`, kind: 'table', x, y, z: 0, turn: 0, size })
const pallet: Item = { id: 'pallet-1', kind: 'pallet', x: 0.8, y: 1, z: 0, turn: 0, size: [1.2, 0.8, 0.144] }
const carton = (weight: number): Item => ({ id: 'box-1', kind: 'box', x: 3, y: 0.86, z: 0.75, turn: 0, size: [0.4, 0.3, 0.25], weight, make: 'carton' })
const small: Item = { id: 'box-1', kind: 'box', x: 2.4, y: 0.78, z: 0.75, turn: 0, size: [0.3, 0.2, 0.2], weight: 3, make: 'carton' }
const common = { speed: 0.7, stand: null, box: 'box-1' } as const

export const jobs: { name: string; input: CarryInput; far: number }[] = [
  ...[8, 25].map((kg) => ({
    name: `Apollo, ${kg} kg from a table to a pallet`, far: 2.95,
    input: { ...common, robot: 'apollo' as const, start: { x: 0, y: -0.1, a: 0 }, items: [table(1, 3), pallet, carton(kg)], goal: { ...carton(kg), x: 0.8, y: 0.78, z: 0.144 }, onto: 'pallet-1' },
  })),
  {
    name: 'Apollo, 8 kg to the middle of a pallet', far: 2.95,
    input: { ...common, robot: 'apollo', start: { x: 0, y: -0.1, a: 0 }, items: [table(1, 3), pallet, carton(8)], goal: { ...carton(8), x: 0.8, y: 1, z: 0.144 }, onto: 'pallet-1' },
  },
  {
    name: 'G1, 3 kg from a table to a table', far: 2.35,
    input: { ...common, robot: 'g1', start: { x: 0, y: -0.3, a: 0 }, items: [table(1, 2.4), table(2, 0.6), small], goal: { ...small, x: 0.6 }, onto: 'table-2' },
  },
]
