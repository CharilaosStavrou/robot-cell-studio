/**
 * Many shifts of the same line. One shift says little about breakdowns: in some nothing happens,
 * and in others half an afternoon is gone. So all of them are run, each with its own numbers.
 */
import type { Kit } from './acts.ts'
import { SHIFTS } from './faults.ts'
import { timingOf } from './lineFrame.ts'
import { sumUp, timesOf } from './losses.ts'
import type { Loss, Times } from './losses.ts'
import { dutyUse, simulate } from './production.ts'
import { piecesOf, splitOf, uses } from './split.ts'
import type { Pieces, Split, Use } from './split.ts'

/** What is needed of a line to run it: how long everything takes. No movement is in it, so it is small. */
export interface Lean {
  kit: Kit
  pieces: Pieces
  ideal: number
}
export interface Shift {
  boxes: number
  /** Repairs of all units that begin in it, and the seconds that the robot loses to them. */
  breakdowns: number
  down: number
}
export interface Many {
  shifts: Shift[]
  /** Boxes in a shift on average, and the range that 8 of 10 shifts fall into. */
  boxes: number
  low: number
  high: number
  /** Share of the shifts without any breakdown. */
  calm: number
  /** The average shift, sorted into good boxes and losses, and into what the robot does. */
  times: Times
  split: Split
  /** Stops for the battery in a shift, on average. */
  stops: number
}

/** The average time of one box without any waiting: of all movements that it takes. */
export function idealOf(kit: Kit): number {
  const all = Object.entries(kit.walker?.acts ?? kit.acts)
  return ['load', 'unload', 'move'].reduce((sum, kind) => {
    const own = all.flatMap(([key, a]) => (key.startsWith(kind) ? [a.seconds] : []))
    return own.length ? sum + own.reduce((x, y) => x + y, 0) / own.length : sum
  }, 0)
}
export function leanOf(kit: Kit): Lean {
  const bare = <T extends object>(list: Record<string, T>, drop: keyof T) => Object.fromEntries(Object.entries(list).map(([key, a]) => [key, { ...a, [drop]: undefined }])) as unknown as Record<string, never>
  const walk = (w: { seconds: number } | null) => (w ? ({ seconds: w.seconds } as never) : null)
  const { walker } = kit
  return {
    kit: {
      ...kit, acts: bare(kit.acts, 'plan'),
      ...(walker && { walker: { ...walker, acts: bare(walker.acts, 'walk'), come: walk(walker.come), trip: walker.trip && { there: walk(walker.trip.there)!, back: walk(walker.trip.back)! } } }),
    },
    pieces: piecesOf(kit), ideal: idealOf(kit),
  }
}

/** The values that 8 of 10 lie between, without the lowest tenth and the highest tenth. */
export function middle(values: readonly number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b)
  const out = Math.floor(sorted.length / 10)
  return [sorted[out], sorted[sorted.length - 1 - out]]
}

export function manyShifts({ kit, pieces, ideal }: Lean, count: number = SHIFTS): Many {
  const { line } = kit.layout
  const timing = timingOf(kit)
  const seconds = line.hours * 3600
  const shifts: Shift[] = []
  const lost: Record<Loss, number> = { down: 0, change: 0, battery: 0, wait: 0, rest: 0, scrap: 0 }
  const all = Object.fromEntries(uses.map((u) => [u, 0])) as Record<Use, number>
  let stops = 0
  for (let shift = 1; shift <= count; shift++) {
    const run = simulate({ ...timing, ...(timing.faults && { faults: { ...timing.faults, shift } }) }, seconds)
    const times = timesOf(run, ideal)
    for (const l of Object.keys(lost) as Loss[]) lost[l] += times.lost[l] / count
    const split = splitOf(kit, run, pieces)
    for (const u of uses) all[u] += split.all[u] / count
    stops += (dutyUse(run)?.stops ?? 0) / count
    shifts.push({ boxes: times.boxes, breakdowns: Object.values(run.downs).reduce((sum, d) => sum + d.length, 0), down: times.lost.down })
  }
  const boxes = shifts.reduce((sum, s) => sum + s.boxes, 0) / count
  const [low, high] = middle(shifts.map((s) => s.boxes))
  return {
    shifts, boxes, low, high, calm: shifts.filter((s) => s.breakdowns === 0).length / count,
    times: sumUp({ planned: seconds, boxes, ideal, lost }, line.scrap ?? 0), split: { boxes, seconds, all }, stops,
  }
}
