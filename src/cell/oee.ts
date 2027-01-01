/**
 * OEE, the overall equipment effectiveness, of the one robot that does the line: the share of the
 * planned time in which it makes good boxes at its own best pace. It compares a robot with its own
 * best and never with another robot, because each has another best.
 *
 * Every second of the shift goes into good boxes or into exactly one loss, so the bar adds up.
 */
import { brokenWait } from './production.ts'
import type { Run, Why } from './production.ts'

/** Losses of availability: repairs, pallet changes, battery stops. Of performance: waiting, and the rest. Of quality: scrap. */
export type Loss = 'down' | 'change' | 'battery' | 'wait' | 'rest' | 'scrap'
export const losses: readonly Loss[] = ['down', 'change', 'battery', 'wait', 'rest', 'scrap']
export const lossWords: Record<Loss, { label: string; text: string; of: 'Availability' | 'Performance' | 'Quality' }> = {
  down: { label: 'Breakdowns', text: 'breakdowns', of: 'Availability' },
  change: { label: 'Pallet changes', text: 'the change of the pallet', of: 'Availability' },
  battery: { label: 'Battery stops', text: 'the stops for the battery', of: 'Availability' },
  wait: { label: 'Waiting', text: 'waiting', of: 'Performance' },
  rest: { label: 'Start and end', text: 'the start and the end of the shift', of: 'Performance' },
  scrap: { label: 'Scrap', text: 'scrap', of: 'Quality' },
}
export interface Times {
  /** Seconds of the planned shift, and the boxes put down in it. */
  planned: number
  boxes: number
  /** Seconds for a box at its own best: the average of its movements, without any waiting. */
  ideal: number
  /** Seconds in which good boxes are made at that pace, and seconds of each loss. */
  good: number
  lost: Record<Loss, number>
}
const batteryWhys: ReadonlySet<Why> = new Set<Why>(['toStation', 'fromStation', 'spare', 'swap', 'charging', 'empty'])

/** Sorts the seconds of a run. `scrap` is the share of the boxes that are no good, the same in every shift. */
export function timesOf(run: Run, ideal: number, scrap = 0): Times {
  const lost: Record<Loss, number> = { down: 0, change: 0, battery: 0, wait: 0, rest: 0, scrap: 0 }
  for (const s of run.arm) {
    if (s.why === 'broken') lost.down += s.seconds
    else if (s.why === 'pallet') lost.change += s.seconds
    else if (batteryWhys.has(s.why)) lost.battery += s.seconds
    else if (s.why !== 'act' && s.why !== 'come') {
      const broken = brokenWait(run, s)
      lost.down += broken
      lost.wait += s.seconds - broken
    }
  }
  const boxes = run.done.filter((t) => t <= run.seconds).length
  return sumUp({ planned: run.seconds, boxes, ideal, lost }, scrap)
}
/** What is left is the first walk, the box in the hands at the end, and places that take longer or shorter than the average. */
export function sumUp({ planned, boxes, ideal, lost }: Omit<Times, 'good'>, scrap: number): Times {
  const made = boxes * ideal
  const rest = planned - lost.down - lost.change - lost.battery - lost.wait - made
  return { planned, boxes, ideal, good: made * (1 - scrap), lost: { ...lost, rest, scrap: made * scrap } }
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
