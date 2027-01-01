/** One side of a comparison, when it is a humanoid. Apart from the arms, so that nobody else has to load its model. */
import { sideCell, sideInput } from '../cell/compare.ts'
import type { CompareJob, Side } from '../cell/compare.ts'
import type { Kit } from '../cell/acts.ts'
import { Cover, EVERY } from '../cell/cover.ts'
import { humanoidOf, weightOf } from '../cell/items.ts'
import { resultOf } from '../cell/runLine.ts'
import { humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyPoses } from './body.ts'
import { boxSolid } from './check.ts'
import { planWalkerLine } from './line.ts'
import { poseAt } from './plan.ts'
import { bodySolids } from './touch.ts'

export function compareWalker({ cell: whole, robot }: CompareJob & { robot: HumanoidId }, progress?: (share: number) => void): Side {
  const cell = sideCell(whole, robot, true)
  const load = cell.line ? weightOf(cell.line.part) : null
  const side: Side = { robot, cell, why: null, plan: null, kit: null, cycle: null, perHour: null, load, payload: humanoidSpecs[robot].payload.value, reach: null, area: null }
  const input = sideInput(whole, robot, true)
  if (!input) return { ...side, why: 'There is no production in this cell.' }
  const r = planWalkerLine(input, (done, of) => progress?.(done / of))
  if (!r.ok) return { ...side, why: r.why }
  const { kit } = r
  const { outcome } = resultOf(kit).result
  const { base } = kit.layout
  // Where it was put, and the station that was put there for it.
  const had = (kind: 'battery') => whole.items.some((i) => i.kind === kind)
  const items = [...cell.items.map((i) => (i.id === kit.walker!.id ? base.find((b) => b.id === i.id)! : i)), ...base.filter((b) => b.kind === 'battery' && !had('battery'))]
  const added = [...(humanoidOf(whole.items) ? [] : ['humanoid' as const]), ...(!had('battery') && items.some((i) => i.kind === 'battery') ? ['battery' as const] : [])]
  return { ...side, cell: { ...cell, items }, kit, cycle: outcome.cycle, perHour: outcome.perHour, area: walkArea(kit), ...(added.length && { added }) }
}

/** The floor that its body and the box cover on all its walks, with the ones to the battery station. */
export function walkArea({ walker, layout }: Kit): number {
  const { robot, come, acts, trip } = walker!
  const model = humanoids[robot]
  const cover = new Cover()
  for (const walk of [...(come ? [come] : []), ...Object.values(acts).map((a) => a.walk), ...(trip ? [trip.there, trip.back] : [])]) {
    const count = Math.ceil(walk.seconds / EVERY)
    for (let i = 0; i <= count; i++) {
      const m = poseAt(walk, Math.min(walk.seconds, i * EVERY))
      cover.add(bodySolids(model, bodyPoses(model, m)).links.flat())
      if (m.box) cover.add([boxSolid(layout.line.part.size, m.box)])
    }
  }
  return cover.area
}
