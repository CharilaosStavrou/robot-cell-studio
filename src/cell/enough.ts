/** Does the conveyor decide a result? A robot that waits for boxes could do more, and that has to be said. */
import type { Kit } from './acts.ts'
import { simulate } from './production.ts'
import type { Run } from './production.ts'
import { timingOf } from './lineFrame.ts'

/** Share of the time that it may wait for boxes before the conveyor counts as the limit. */
export const STARVED = 0.01
/** Share of the run that it waits for boxes. The first one does not count: it always has to come first. */
export function waitsForBoxes(run: Run): number {
  const from = run.first[0] ?? run.seconds
  return run.arm.reduce((sum, s) => sum + (s.why === 'part' && s.start >= from ? s.seconds : 0), 0) / run.seconds
}
/** The longest time in whole seconds from one box to the next that keeps all of them busy, or null when even a full belt is too slow. */
export function enoughFor(kits: readonly Kit[], now: number): number | null {
  const runWith = (kit: Kit, interval: number) => {
    const { line } = kit.layout
    return simulate(timingOf(kit, { ...line, belt: { ...line.belt, interval } }), line.hours * 3600)
  }
  const waits = (run: Run) => waitsForBoxes(run) * run.seconds >= 1
  const full = kits.map((kit) => runWith(kit, 1))
  if (full.some(waits)) return null
  // Nobody can have fewer boxes than the quickest one puts down, so the search begins there.
  const quickest = Math.min(...full.map((run) => run.seconds / Math.max(1, run.done.filter((t) => t <= run.seconds).length)))
  for (let every = Math.min(Math.ceil(now) - 1, Math.ceil(quickest)); every >= 1; every--) if (!kits.some((kit) => waits(runWith(kit, every)))) return every
  return null
}
