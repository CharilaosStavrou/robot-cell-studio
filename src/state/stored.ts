/** Finds the plan that comes with an example, when the open cell is exactly that example. */
import type { Kit, LineInput } from '../cell/acts.ts'
import { examples } from '../cell/examples.ts'
import type { Plan, PlanInput } from '../cell/planner.ts'
import { keyOf, lineInputOf, planInputOf } from '../cell/stored.ts'
import type { Stored } from '../cell/stored.ts'

const files = import.meta.glob<string>('../cell/plans/*.json', { query: '?url', import: 'default', eager: true })

/** The example each fingerprint belongs to. */
let known: Map<string, string> | null = null
function exampleOf(key: string): string | undefined {
  known ??= new Map(
    examples.flatMap(({ id, cell }) => {
      const [task, line] = [planInputOf(cell), lineInputOf(cell)]
      return [task, line].flatMap((input): [string, string][] => (input ? [[keyOf(input), id]] : []))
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
  const key = keyOf(input)
  const id = exampleOf(key)
  return (id && load(id)?.then((s) => (s.task?.key === key ? s.task.plan : null), () => null)) || null
}
export function storedKit(input: LineInput): Promise<Kit | null> | null {
  const key = keyOf(input)
  const id = exampleOf(key)
  return (id && load(id)?.then((s) => (s.line?.key === key ? s.line.kit : null), () => null)) || null
}
