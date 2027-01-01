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
  for (let every = Math.ceil(now) - 1; every >= 1; every--) {
    const busy = kits.every((kit) => {
      const { line } = kit.layout
      const run = simulate(timingOf(kit, { ...line, belt: { ...line.belt, interval: every } }), line.hours * 3600)
      return waitsForBoxes(run) * run.seconds < 1
    })
    if (busy) return every
  }
  return null
}
