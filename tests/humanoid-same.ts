/** Cells and a planner for the tests that ask for the same answer everywhere. */
import { vi } from 'vitest'
import type { Item } from '../src/cell/items.ts'
import type { PlanInput } from '../src/cell/planner.ts'
import { alone, shared } from './humanoid-cells.ts'
import { jobs } from './humanoid-jobs.ts'

const change = (input: PlanInput, id: string, patch: Partial<Item>): PlanInput => ({ ...input, items: input.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })
/** One that works, and one that is refused at once and gets a fix. */
export const cells: Record<string, PlanInput> = {
  'the G1 and the arm': shared,
  'a box on the floor': change(alone, 'box-1', { z: 0, y: 0.2 }),
}
/** Here the search for a plan runs into its limit, and so does the one for a fix. */
export const hopeless = change(alone, 'box-1', { size: [0.6, 0.4, 0.4], y: 1.5, weight: 15 })
/** The planner as after a fresh start of the app. */
export async function fresh() {
  vi.resetModules()
  const [{ planAll }, { crewFixes }, { planCarry }, { looks }] = await Promise.all([
    import('../src/humanoid/crew.ts'), import('../src/humanoid/fixes.ts'), import('../src/humanoid/task.ts'), import('../src/humanoid/work.ts'),
  ])
  return {
    ask(input: PlanInput) {
      const result = planAll(input)
      return { result, fixes: result.ok ? [] : crewFixes(input, result) }
    },
    /** One box, with a search that is cut short after some looks. */
    short: () => [300, 1000, 9000].map((n) => planCarry(jobs.find((j) => j.name.startsWith('Apollo, 8 kg from'))!.input, [], undefined, looks(n))),
  }
}
