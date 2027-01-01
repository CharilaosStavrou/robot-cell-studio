/**
 * Where the seconds of a shift go: into good boxes at the robot's own best pace, or into exactly one
 * loss. So everything adds up to the planned time. The OEE is made from this, in oee.ts.
 */
import { brokenWait } from './production.ts'
import type { Run, Why } from './production.ts'

/** Losses of availability: repairs, pallet changes, battery stops. Of performance: waiting, and the rest. Of quality: scrap. */
export type Loss = 'down' | 'change' | 'battery' | 'wait' | 'rest' | 'scrap'
export const losses: readonly Loss[] = ['down', 'change', 'battery', 'wait', 'rest', 'scrap']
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
