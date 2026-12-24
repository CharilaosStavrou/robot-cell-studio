/** Sentences for the user about what the arm runs into. */
import { linkName } from '../robots/catalog.ts'
import type { RobotId } from '../robots/models.ts'
import { ROBOT } from './check.ts'
import type { ArmHits } from './check.ts'
import { itemName } from './items.ts'
import type { Item } from './items.ts'

export const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function nameIn(items: readonly Item[], id: string): string {
  if (id === ROBOT) return 'the robot stand'
  const item = items.find((i) => i.id === id)
  return item ? itemName(item) : ''
}

/** One phrase for each thing the arm runs into, like "the forearm runs into Table 1". */
export function armPhrases(robot: RobotId, arm: ArmHits, items: readonly Item[]): string[] {
  const part = (links: number[]) => `the ${linkName(robot, links.at(-1)!)}`
  const out = arm.items.map(({ id, links }) => `${part(links)} runs into ${nameIn(items, id)}`)
  if (arm.stand.length) out.push(`${part(arm.stand)} runs into the robot stand`)
  if (arm.floor.length) out.push(`${part(arm.floor)} goes through the floor`)
  for (const [a, b] of arm.self.slice(0, 1)) {
    out.push(`the arm passes through itself: the ${linkName(robot, b)} and the ${linkName(robot, a)}`)
  }
  return out
}
