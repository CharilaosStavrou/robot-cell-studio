/** The short reason over a box that whoever has to take it cannot take. */
import { HANDS, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import type { Move } from './job.ts'
import { humanoidOf, weightOf } from './items.ts'
import type { Item } from './items.ts'
import { checkPart } from './load.ts'

/** A box that is in the task is held against the robot that does it. Any other one against the robot that is chosen for the next part. */
export function markOf(part: Item, items: readonly Item[], moves: readonly Move[], doer: 'arm' | 'humanoid', robot: RobotId, gripper: boolean, hand?: Hand): string | null {
  if (part.kind !== 'box') return null
  const me = humanoidOf(items)
  const own = moves.filter((m) => m.part === part.id)
  const by = new Set(own.length ? own.map((m) => m.by ?? 'arm') : [me ? doer : 'arm'])
  if (by.has('humanoid') && me) {
    if (weightOf(part) > humanoidSpecs[me.kind].payload.value + 1e-9) return 'Too heavy'
    const { across, tall } = HANDS[me.kind]
    const [w, d, h] = part.size
    if (![w, d].some((v) => v >= across[0] - 1e-9 && v <= across[1] + 1e-9) || h < tall[0] - 1e-9 || h > tall[1] + 1e-9) return 'Wrong size'
  }
  return by.has('arm') && gripper ? (checkPart(part, robot, true, hand).problems[0]?.short ?? null) : null
}
