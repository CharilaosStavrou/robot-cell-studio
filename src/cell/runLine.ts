/** Plans a production line and runs it, and runs it once more with one value changed. */
import { planLine } from './acts.ts'
import type { Kit, LineInput } from './acts.ts'
import { usualFault } from './faults.ts'
import { powerOf } from './line.ts'
import type { Line } from './line.ts'
import { timingOf } from './lineFrame.ts'
import { idealOf, leanOf } from './many.ts'
import type { Lean } from './many.ts'
import { timesOf } from './losses.ts'
import type { Times } from './losses.ts'
import type { Failure } from './planner.ts'
import { humanoidOf } from './items.ts'
import { batteryOf, bottleneckOf, dutyUse, outcomeOf, simulate } from './production.ts'
import type { BatteryUse, Bottleneck, DutyUse, Outcome, Run } from './production.ts'
import { SAME_MOVES } from './stored.ts'
import { WALK_SPEED } from '../robots/humanoidCatalog.ts'

/** The one value of a "what if". */
export type WhatKey = 'machining' | 'interval' | 'pace' | 'walk' | 'swap' | 'count' | 'way' | 'between' | 'repair'
export interface What {
  key: WhatKey
  /** For `way`: 0 is a swap, 1 is standing and charging. */
  value: number
}
type Where = Pick<LineInput, 'line' | 'items'>
/** The same line with one other value. The walking speed belongs to the humanoid, and everything else to the line. */
export function withWhat<T extends Where>(input: T, { key, value }: What): T {
  const { line, items } = input
  if (key === 'walk') {
    const me = humanoidOf(items)
    return { ...input, items: items.map((i) => (i !== me ? i : (({ pace: _, ...rest }) => (Math.abs(value - WALK_SPEED.usual) < 1e-6 ? rest : { ...rest, pace: value }))(i))) }
  }
  const power = (patch: Partial<ReturnType<typeof powerOf>>) => ({ ...line, power: { ...powerOf(line), ...patch } })
  const next: Line =
    key === 'interval' ? { ...line, belt: { ...line.belt, interval: value } }
    : key === 'swap' ? power({ swap: value })
    : key === 'count' ? power({ count: Math.round(value) })
    : key === 'way' ? power({ way: value ? 'charge' : 'swap' })
    : key === 'between' || key === 'repair' ? { ...line, faults: { seed: 1, shift: 1, ...line.faults, robot: { ...(line.faults?.robot ?? usualFault), [key]: value } } }
    : { ...line, [key]: value }
  return { ...input, line: next }
}
export function valueOf({ line, items }: Where, key: WhatKey): number {
  if (key === 'walk') return humanoidOf(items)?.pace ?? WALK_SPEED.usual
  if (key === 'interval') return line.belt.interval
  if (key === 'way') return powerOf(line).way === 'charge' ? 1 : 0
  // Zero stands for a robot that never breaks down.
  if (key === 'between' || key === 'repair') return line.faults?.robot?.[key] ?? 0
  return key === 'swap' || key === 'count' ? powerOf(line)[key] : line[key]
}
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
  /** What the battery of the humanoid costs, and the seconds that it needs to the station and back. */
  duty: DutyUse | null
  /** Every second of whoever does the line: good boxes or one loss. */
  times: Times
  /** The value of a "what if" that this belongs to, when it has one. */
  what?: What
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
  | { kind: 'after'; what: What; result: Result; lean: Lean }
  | { kind: 'done' }

export function resultOf(kit: Kit): { run: Run; result: Result } {
  const { line, count } = kit.layout
  const timing = timingOf(kit)
  const run = simulate(timing, line.hours * 3600)
  const { mobile } = timing
  void count
  const ideal = idealOf(kit)
  return {
    run,
    result: {
      line, outcome: outcomeOf(run), neck: bottleneckOf(timing), arm: ideal, times: timesOf(run, ideal, line.scrap),
      trip: mobile && mobile.inn + mobile.out + mobile.away, held: run.held, queue: run.queue, battery: kit.walker ? null : batteryOf(run), duty: dutyUse(run),
    },
  }
}

/** What the page needs of a kit: the worlds that the movements were checked in stay here. */
export const light = (kit: Kit): Kit => ({
  ...kit,
  acts: Object.fromEntries(Object.entries(kit.acts).map(([key, a]) => [key, { ...a, plan: { ...a.plan, worlds: a.plan.worlds.map(() => []) } }])),
})

/** `by` is what plans the movements. For a humanoid that is another one, so that nobody else has to load it. */
export function runLine({ input, what }: LineJob, send: (message: LineMessage) => void, by: typeof planLine = planLine) {
  const plan = (own: LineInput, after: boolean) => {
    const r = by(own, (done, of) => send({ kind: 'progress', done, of, after }))
    if (r.ok) return r.kit
    send({ kind: 'failure', failure: { ...r, world: undefined }, after })
    return null
  }
  const kit = plan(input, false)
  if (kit) {
    send({ kind: 'result', kit: light(kit), ...resultOf(kit) })
    if (what) {
      const own = withWhat(input, what)
      const other = SAME_MOVES.includes(what.key) ? { ...kit, layout: { ...kit.layout, line: own.line } } : plan(own, true)
      if (other) send({ kind: 'after', what, result: { ...resultOf(other).result, what }, lean: leanOf(other) })
    }
  }
  send({ kind: 'done' })
}
