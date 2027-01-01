/** What the report needs for the cost: the average boxes of both robots, from what was compared or what comes with an example. */
import type { Cell } from '../cell/file.ts'
import { plantOf } from '../cell/cost.ts'
import { breaks } from '../cell/faults.ts'
import { humanoidOf } from '../cell/items.ts'
import { isWalker } from '../cell/sides.ts'
import type { Doer } from '../cell/sides.ts'
import type { CostInput } from '../report/costPage.ts'
import { useCompare } from './compare.ts'
import { prepare } from './shifts.ts'
import { storedSide } from './stored.ts'
import { worked } from './worked.ts'

/** Null when nobody typed in a cost. Planning takes half a minute, so a pair that was never compared is 'unknown'. */
export async function costFor(cell: Cell): Promise<CostInput | 'unknown' | null> {
  const { cost, line } = cell
  if (!cost || !line) return null
  const { pair: last } = useCompare.getState()
  const walker: Doer = humanoidOf(cell.items)?.kind ?? (cost.robots.g1 && !cost.robots.apollo ? 'g1' : 'apollo')
  for (const pair of [...(last.some(isWalker) ? [last] : []), [cell.robot.model, walker] as const]) {
    const sides = await Promise.all(pair.map((who) => storedSide(cell, who)))
    if (!sides.every((s) => s !== null)) continue
    const plants = sides.map((s) => {
      if (!s.kit) return null
      const { kit, split } = worked(s.kit, null, line.faults)
      const many = prepare(kit)
      return plantOf(s.robot, many ? many.boxes : split.boxes, many, line.scrap)
    })
    return { cost, pair, plants, hours: line.hours, faults: breaks(line.faults) ? line.faults : undefined, boxes: line.part.make !== 'metal' }
  }
  return 'unknown'
}
