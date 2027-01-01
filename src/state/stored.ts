/** Finds the plan that comes with an example, when the open cell is exactly that example. */
import type { Kit, LineInput } from '../cell/acts.ts'
import { isWalker, sideCell, sideInput } from '../cell/sides.ts'
import type { Side } from '../cell/compare.ts'
import type { Doer } from '../cell/sides.ts'
import { examples } from '../cell/examples.ts'
import type { Cell } from '../cell/file.ts'
import type { Plan, PlanInput } from '../cell/planner.ts'
import { keyOf, lineInputOf, movesKeyOf, planInputOf, relined } from '../cell/stored.ts'
import type { Stored } from '../cell/stored.ts'

const files = import.meta.glob<string>('../cell/plans/*.json', { query: '?url', import: 'default', eager: true })

/** The example that a plan belongs to, and its name in the file there. A task is found by everything in it, a line by what its movements depend on. */
let known: Map<string, { id: string; key: string }> | null = null
function exampleOf(key: string) {
  known ??= new Map(
    examples.flatMap(({ id, cell, against }) => {
      const task = planInputOf(cell)
      const sides = against && isWalker(against) ? [cell.robot.model, against].map((who) => sideInput(cell, who, true)) : []
      return [
        ...(task ? [[keyOf(task), { id, key: keyOf(task) }] as const] : []),
        ...[lineInputOf(cell), ...sides].flatMap((input) => (input ? [[movesKeyOf(input), { id, key: keyOf(input) }] as const] : [])),
      ]
    }),
  )
  return known.get(key)
}

const loaded = new Map<string, Promise<Stored>>()
function load(id: string): Promise<Stored> | null {
  const url = files[`../cell/plans/${id}.json`]
  if (!url) return null
  let found = loaded.get(id)
  if (!found) {
    found = fetch(url).then((r) => (r.ok ? (r.json() as Promise<Stored>) : Promise.reject(new Error(String(r.status)))))
    found.catch(() => loaded.delete(id)) // so that it is tried again next time
    loaded.set(id, found)
  }
  return found
}

/** Fetches the plan of an example before it is needed. */
export const warmUp = (id: string) => void load(id)?.catch(() => {})

/** The stored plan of an example, for showing it without opening it. */
export const storedExample = (id: string): Promise<Stored> => load(id) ?? Promise.reject(new Error('No plan'))

/** Null when there is none. The promise gives null when the file does not load or belongs to another cell. */
export function storedPlan(input: PlanInput): Promise<Plan | null> | null {
  const found = exampleOf(keyOf(input))
  return (found && load(found.id)?.then((s) => (s.task?.key === found.key ? s.task.plan : null), () => null)) || null
}
export function storedKit(input: LineInput): Promise<Kit | null> | null {
  const found = exampleOf(movesKeyOf(input))
  return (found && load(found.id)?.then((s) => (s.line?.key === found.key ? relined(s.line.kit, input.line) : null), () => null)) || null
}
/** Sides that were planned in this visit, by what their movements depend on. They are there again for the report, and when the comparison is opened once more. */
const planned = new Map<string, Side>()
export function keepSide(cell: Cell, who: Doer, side: Side) {
  const input = sideInput(cell, who, true)
  if (!input) return
  if (planned.size > 5) planned.delete(planned.keys().next().value!)
  planned.set(movesKeyOf(input), side)
}
/** One side of a comparison with a humanoid. */
export function storedSide(cell: Cell, who: Doer): Promise<Side | null> | null {
  const input = sideInput(cell, who, true)
  const own = input && planned.get(movesKeyOf(input))
  // Its cell has what the comparison put into it, such as a battery station.
  if (own) return Promise.resolve({ ...own, kit: own.kit && relined(own.kit, input.line), cell: { ...own.cell, line: input.line } })
  const found = input && exampleOf(movesKeyOf(input))
  if (!found) return null
  const find = (s: Stored): Side | null => {
    const side = s.sides?.find((o) => o.key === found.key)?.side
    return side ? { ...side, kit: side.kit && relined(side.kit, input.line), cell: sideCell(cell, who, true) } : null
  }
  return load(found.id)?.then(find, () => null) ?? null
}
