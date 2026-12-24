/** Plans a production line and runs it, and runs it once more with one value changed. */
import { planLine } from './acts.ts'
import type { Kit, LineInput } from './acts.ts'
import type { Line } from './line.ts'
import { timingOf } from './lineFrame.ts'
import type { Failure } from './planner.ts'
import { batteryOf, bottleneckOf, outcomeOf, simulate } from './production.ts'
import type { BatteryUse, Bottleneck, Outcome, Run } from './production.ts'

/** The one value of a "what if". */
export type WhatKey = 'machining' | 'interval' | 'pace'
export interface What {
  key: WhatKey
  value: number
}
export const withWhat = (line: Line, { key, value }: What): Line =>
  key === 'interval' ? { ...line, belt: { ...line.belt, interval: value } } : { ...line, [key]: value }
export const valueOf = (line: Line, key: WhatKey) => (key === 'interval' ? line.belt.interval : line[key])

export interface Result {
  line: Line
  outcome: Outcome
  neck: Bottleneck
  /** Seconds of the arm for one part, and of one trip of the mobile robot. */
  arm: number
  trip: number | null
  held: number
  queue: number
  battery: BatteryUse | null
}
export interface LineJob {
  input: LineInput
  what: What | null
}
export type LineMessage =
  | { kind: 'progress'; done: number; of: number; after: boolean }
  | { kind: 'failure'; failure: Failure; after: boolean }
  | { kind: 'result'; kit: Kit; run: Run; result: Result }
  /** The same line with the value of the "what if". */
  | { kind: 'after'; what: What; result: Result }
  | { kind: 'done' }

export function resultOf(kit: Kit): { run: Run; result: Result } {
  const { line, count } = kit.layout
  const timing = timingOf(kit)
  const run = simulate(timing, line.hours * 3600)
  const acts = Object.values(kit.acts)
  const mean = (kind: string) => {
    const own = acts.filter((_, i) => Object.keys(kit.acts)[i].startsWith(kind))
    return own.length ? own.reduce((sum, a) => sum + a.seconds, 0) / own.length : 0
  }
  const { mobile } = timing
  void count
  return {
    run,
    result: {
      line, outcome: outcomeOf(run), neck: bottleneckOf(timing), arm: mean('load') + mean('unload') + mean('move'),
      trip: mobile && mobile.inn + mobile.out + mobile.away, held: run.held, queue: run.queue, battery: batteryOf(run),
    },
  }
}

/** What the page needs of a kit: the worlds that the movements were checked in stay here. */
export const light = (kit: Kit): Kit => ({
  ...kit,
  acts: Object.fromEntries(Object.entries(kit.acts).map(([key, a]) => [key, { ...a, plan: { ...a.plan, worlds: a.plan.worlds.map(() => []) } }])),
})

export function runLine({ input, what }: LineJob, send: (message: LineMessage) => void) {
  const plan = (own: LineInput, after: boolean) => {
    const r = planLine(own, (done, of) => send({ kind: 'progress', done, of, after }))
    if (r.ok) return r.kit
    send({ kind: 'failure', failure: { ...r, world: undefined }, after })
    return null
  }
  const kit = plan(input, false)
  if (kit) {
    send({ kind: 'result', kit: light(kit), ...resultOf(kit) })
    if (what) {
      const line = withWhat(input.line, what)
      const other = plan({ ...input, line }, true)
      if (other) send({ kind: 'after', what, result: resultOf(other).result })
    }
  }
  send({ kind: 'done' })
}
