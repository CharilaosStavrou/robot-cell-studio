/**
 * OEE, the overall equipment effectiveness, of the one robot that does the line: the share of the
 * planned time in which it makes good boxes at its own best pace. It compares a robot with its own
 * best and never with another robot, because each has another best.
 */
import { losses } from './losses.ts'
import type { Loss, Times } from './losses.ts'

export const lossWords: Record<Loss, { label: string; text: string; of: 'Availability' | 'Performance' | 'Quality' }> = {
  down: { label: 'Breakdowns', text: 'breakdowns', of: 'Availability' },
  change: { label: 'Pallet changes', text: 'the change of the pallet', of: 'Availability' },
  battery: { label: 'Battery stops', text: 'the stops for the battery', of: 'Availability' },
  wait: { label: 'Waiting', text: 'waiting', of: 'Performance' },
  rest: { label: 'Start and end', text: 'the start and the end of the shift', of: 'Performance' },
  scrap: { label: 'Scrap', text: 'scrap', of: 'Quality' },
}
export interface Oee {
  /** Shares. The fourth is the product of the other three. */
  availability: number
  performance: number
  quality: number
  oee: number
}
export function oeeOf({ planned, good, lost }: Times): Oee {
  const runs = planned - lost.down - lost.change - lost.battery
  const made = good + lost.scrap
  return { availability: runs / planned, performance: runs > 0 ? made / runs : 0, quality: made > 0 ? good / made : 1, oee: good / planned }
}
/** The loss that takes most of the planned time, or null when nothing is lost. */
export const biggestLoss = ({ lost }: Times): Loss | null => {
  const most = losses.reduce((best, l) => (lost[l] > lost[best] ? l : best))
  return lost[most] >= 1 ? most : null
}
