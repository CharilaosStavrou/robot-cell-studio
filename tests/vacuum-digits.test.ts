/**
 * The vacuum gripper is square, so a quarter turn of it is as good as none. The last digit of a
 * sine, in which browsers differ, must not choose between two such ways.
 */
import { afterEach, expect, it, vi } from 'vitest'
import type { LineInput } from '../src/cell/acts.ts'
import { kinds } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import type { PlanInput } from '../src/cell/planner.ts'
import { models, robotIds } from '../src/robots/models.ts'
import { difference, otherMaths, restore } from './other-maths.ts'

afterEach(restore)
/** A hundredth of a millimetre. The elbow of an arm with seven joints is free, so the solver ends a little differently there. Another choice would be far more. */
const SAME = 1e-5
const carton = (n: number, x: number, y: number, weight: number): Item => ({ id: `box-${n}`, kind: 'box', x, y, z: 0.75, turn: 0, size: [0.4, 0.3, 0.25], weight, make: 'carton' })
const table: Item = { id: 'table-1', kind: 'table', x: 0.1, y: -0.85, z: 0, turn: 0, size: [1.2, 0.7, 0.75] }
const pallet: Item = { id: 'pallet-1', kind: 'pallet', x: 0.1, y: 0.85, z: 0, turn: 0, size: [...kinds.pallet.size] }
const task = (robot: PlanInput['robot'], weight: number): PlanInput => ({
  robot, gripper: true, hand: 'vacuum', closed: false, joints: models[robot].ready.slice(), place: { x: 0, y: 0, turn: 0 }, items: [table, pallet, carton(1, -0.15, -0.72, weight), carton(2, 0.35, -0.72, weight)],
  moves: [{ part: 'box-1', to: 'pallet-1', x: 0.21, y: -0.1, turn: 0 }, { part: 'box-2', to: 'pallet-1', x: -0.21, y: -0.1, turn: 0 }],
})
const line: LineInput = {
  robot: 'ur10e', gripper: true, hand: 'vacuum', joints: models.ur10e.ready.slice(), place: { x: 0, y: 0, turn: 180 },
  items: [{ id: 'conveyor-1', kind: 'conveyor', x: 1.1, y: 0.85, z: 0, turn: 180, size: [2.8, 0.5, 0.75] }, { ...pallet, x: -0.95, y: -0.1, turn: -90 }],
  line: {
    from: 'conveyor-1', machine: null, to: 'pallet-1', part: { make: 'carton', size: [0.4, 0.3, 0.25], weight: 3 }, belt: { speed: 0.2, interval: 8 }, machining: 45, pace: 0.5,
    stack: { columns: 2, rows: 2, layers: 1 }, change: 60, trip: { count: 4, away: 60 }, battery: { start: 1, low: 0.2, full: 0.9 }, hours: 8,
  },
}
/** The planner as after a fresh start of the app. */
async function fresh() {
  vi.resetModules()
  const [{ planTask }, { findFixes }, { planLine }] = await Promise.all([import('../src/cell/shift.ts'), import('../src/cell/fixes.ts'), import('../src/cell/acts.ts')])
  return {
    ask: (input: PlanInput) => {
      const result = planTask(input)
      return { result, fixes: result.ok ? [] : findFixes(input, result) }
    },
    run: () => planLine(line),
  }
}

/** Closer and with a smaller carton, so that every arm can do it. */
const near = (robot: PlanInput['robot']): PlanInput => ({
  ...task(robot, 1),
  items: [{ ...table, y: -0.68, size: [1, 0.6, 0.6] }, { ...table, id: 'table-2', y: 0.68, size: [1, 0.6, 0.6] }, { ...carton(1, 0.1, -0.6, 1), z: 0.6, size: [0.3, 0.2, 0.2] }],
  moves: [{ part: 'box-1', to: 'table-2', x: 0.05, y: -0.1, turn: 0 }],
})
const cases = [...robotIds.map((r) => [r, near(r)] as const), ['ur10e, two cartons on a pallet', task('ur10e', 1)] as const, ['ur5e, too far away', task('ur5e', 1)] as const]
it.each(cases)('%s: the same plan, reason and fixes with other last digits', async (name, input) => {
  const wanted = (await fresh()).ask(input)
  expect(wanted.result.ok).toBe(!name.includes('far'))
  for (const seed of [1, 2]) {
    otherMaths(seed)
    const got = (await fresh()).ask(input)
    restore()
    expect(difference(wanted, got, '', SAME)).toBeNull()
  }
  console.log(`${name}: ${wanted.result.ok ? `${wanted.result.plan.seconds.toFixed(1)} s` : wanted.result.why}`)
})
it('the same movements in production with other last digits', async () => {
  const wanted = (await fresh()).run()
  expect(wanted.ok).toBe(true)
  otherMaths(3)
  const got = (await fresh()).run()
  restore()
  expect(difference(wanted, got, '', SAME)).toBeNull()
})
it('does not depend on what was planned before', async () => {
  const used = await fresh()
  used.ask(task('ur10e', 2))
  used.run()
  expect(JSON.stringify(used.ask(task('ur10e', 1)))).toBe(JSON.stringify((await fresh()).ask(task('ur10e', 1))))
})
