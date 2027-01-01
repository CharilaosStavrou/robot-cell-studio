/**
 * Breakdowns. Nobody publishes how often a robot, a machine or a conveyor in a cell like this one
 * breaks down, so both times are assumptions that the user sets, and there are none until then.
 * The time of work between two breakdowns and the time of a repair are exponential: how long a
 * unit has run since the last one says nothing about the next one.
 *
 * The numbers come from a generator of our own that counts in whole numbers of 32 bits. So the
 * same seed gives the same shift on every computer, and nothing here asks the browser for chance.
 */

/** The unit that does the line (an arm or a humanoid), the CNC machine, every conveyor of the line, the MiR250. */
export type Unit = 'robot' | 'machine' | 'belt' | 'mobile'
export const units: readonly Unit[] = ['robot', 'machine', 'belt', 'mobile']
export interface Fault {
  /** Hours of work between two breakdowns, on average. */
  between: number
  /** Minutes until it works again, on average. */
  repair: number
}
export type Faults = { seed: number; /** Which of the shifts is played, from 1. */ shift: number } & { [U in Unit]?: Fault }

/** So many shifts make the average. */
export const SHIFTS = 200
export const FAULT_RANGE = { between: [0.1, 10000], repair: [0.5, 1440], seed: [1, 999999], shift: [1, SHIFTS] } as const satisfies Record<string, readonly [number, number]>
/** Where the user starts when breakdowns are switched on. Round numbers, and no claim about any product. */
export const usualFault: Fault = { between: 8, repair: 30 }
export const breaks = (faults: Faults | undefined): faults is Faults => faults !== undefined && units.some((u) => faults[u])

/** Random numbers between 0 and 1, never one of the two (sfc32). The same start gives the same numbers. */
export function numbers(...start: readonly number[]): () => number {
  let [a, b, c, d] = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 1]
  const next = () => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return ((t >>> 0) + 0.5) / 4294967296
  }
  for (const s of start) {
    a = (a ^ s) | 0
    for (let i = 0; i < 12; i++) next()
  }
  return next
}

/** Seconds with this average, to the millisecond. Browsers may differ in the last digit of a logarithm, and that is gone then. */
const draw = (next: () => number, mean: number) => Math.max(0.001, Math.round(-Math.log(next()) * mean * 1000) / 1000)

/** It stands still after so many seconds of a piece of work, for so long. */
export interface Pause {
  at: number
  seconds: number
}
/** When one unit breaks down. Its clock goes only while it works. */
export class Wear {
  private readonly fault: Fault
  private readonly next: () => number
  /** Seconds of work until the next breakdown. */
  private left: number
  constructor(fault: Fault, seed: number, shift: number, unit: number) {
    this.fault = fault
    this.next = numbers(seed, shift, unit)
    this.left = draw(this.next, fault.between * 3600)
  }
  /** It works for so long now. Says where in this work it breaks down, and how long each repair takes. */
  work(seconds: number): Pause[] {
    const out: Pause[] = []
    let done = 0
    while (this.left < seconds - done) {
      done += this.left
      out.push({ at: done, seconds: draw(this.next, this.fault.repair * 60) })
      this.left = draw(this.next, this.fault.between * 3600)
    }
    this.left -= seconds - done
    return out
  }
}

/** From when to when a unit is being repaired, in order. */
export type Down = [start: number, end: number]
/**
 * A moment that was worked out as if nothing broke down, `at`, for work that began at `from`. It
 * comes later by every repair in between. Without a repair it is the very same number.
 */
export function late(downs: readonly Down[], from: number, at: number): number {
  for (const [a, b] of downs) {
    if (b <= from) continue
    if (a >= at) break
    at += b - Math.max(a, from)
  }
  return at
}
/** Seconds of work from one moment to another, without the repairs in between. */
export const worked = (downs: readonly Down[], from: number, to: number): number => (downs.length ? to - from - shared(downs, from, to) : to - from)
/** Seconds that a stretch of time shares with repairs. */
export function shared(downs: readonly Down[], from: number, to: number): number {
  let seconds = 0
  for (const [a, b] of downs) {
    if (a >= to) break
    if (b > from) seconds += Math.min(b, to) - Math.max(a, from)
  }
  return seconds
}
/** The repair that is going on at a moment, or undefined. */
export const downAt = (downs: readonly Down[], time: number): Down | undefined => downs.find(([a, b]) => a <= time && time < b)

/** A conveyor runs all the time, also under boxes that stand still. So only its own repairs stop its clock. */
export function runsOn(wear: Wear, seconds: number): Down[] {
  const out: Down[] = []
  let at = 0
  for (const p of wear.work(seconds)) {
    // What the repairs before have taken is not work.
    const start = p.at + at
    if (start >= seconds) break
    out.push([start, start + p.seconds])
    at += p.seconds
  }
  return out
}
