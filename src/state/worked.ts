/** The shift of each side of the comparison. Only the comparison needs it, so the first page does not load it. */
import type { Kit } from '../cell/acts.ts'
import type { Faults } from '../cell/faults.ts'
import type { Run } from '../cell/production.ts'
import { resultOf } from '../cell/runLine.ts'
import type { Result } from '../cell/runLine.ts'
import { splitOf } from '../cell/split.ts'
import type { Split } from '../cell/split.ts'
import { relined } from '../cell/stored.ts'

export interface Worked {
  kit: Kit
  run: Run
  result: Result
  split: Split
}
const workedOut = new WeakMap<Kit, Map<string, Worked>>()
/** The run of a side, with its own boxes or with more of them, and with these breakdowns. No movement changes with that, so it takes no time. */
export function worked(kit: Kit, every: number | null, faults?: Faults): Worked {
  const { faults: _, ...line } = kit.layout.line
  const interval = every ?? line.belt.interval
  const key = JSON.stringify([interval, faults])
  let list = workedOut.get(kit)
  if (!list) workedOut.set(kit, (list = new Map()))
  let found = list.get(key)
  if (!found) {
    const own = relined(kit, { ...line, belt: { ...line.belt, interval }, ...(faults && { faults }) })
    const { run, result } = resultOf(own)
    list.set(key, (found = { kit: own, run, result, split: splitOf(own, run) }))
  }
  return found
}
