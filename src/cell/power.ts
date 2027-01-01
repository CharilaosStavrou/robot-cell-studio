/**
 * The batteries of a humanoid. Its maker gives one number, how long a battery lasts, and no test
 * conditions. So the battery is taken to go down evenly with time while the robot is on, whatever
 * it does. Nobody gives a time for a swap or for charging: both are assumptions that can be changed.
 */
import { g1Battery, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import type { HumanoidId } from '../robots/humanoids.ts'

const HOUR = 3600

export interface Power {
  /** A battery that is ready goes in, or the robot stands and charges its own. */
  way: 'swap' | 'charge'
  /** Share of a full battery at which it goes to the station. */
  low: number
  /** Seconds for a swap. */
  swap: number
  /** Hours from empty to full. A battery that is not empty needs its share of that. */
  charge: number
  /** All batteries, with the one in the robot. Each spare one has a charger of its own. */
  count: number
}
export const POWER_RANGE = { low: [0.05, 0.8], swap: [5, 3600], charge: [0.25, 12], count: [1, 10] } as const satisfies Record<string, readonly [number, number]>
/** Where the user starts. Assumptions, the same for both robots. */
export const usualPower: Power = { way: 'swap', low: 0.2, swap: 120, charge: 2, count: 3 }

/** Hours that charging takes at least: 9 Ah at 5 A for the G1. For Apollo there is nothing to work it out from. */
export const leastCharge: Record<HumanoidId, number> = { apollo: 0, g1: g1Battery.holds.value / g1Battery.charger.value }
export const lifeSeconds = (robot: HumanoidId) => humanoidSpecs[robot].battery.value * HOUR
export const chargeSeconds = (robot: HumanoidId, { charge }: Power) => Math.max(charge, leastCharge[robot]) * HOUR

/** What a run has to know about the batteries, in seconds. */
export interface Duty extends Power {
  /** From full to empty, and from empty to full. */
  life: number
  fill: number
  /** The walk to the station and back, or null when there is no station. */
  trip: { there: number; back: number } | null
}
export const dutyOf = (robot: HumanoidId, power: Power, trip: Duty['trip']): Duty => ({ ...power, life: lifeSeconds(robot), fill: chargeSeconds(robot, power), trip })

/** The batteries over a run: the one in the robot, the ones at a charger, and the ones that are ready. */
export class Batteries {
  /** How full the one in the robot is at some moments, evenly in between. */
  readonly curve: [number, number][] = [[0, 1]]
  private readonly duty: Duty
  /** When the one in the robot was full. */
  private since = 0
  /** When each spare one is ready. */
  private readonly spares: number[]
  constructor(duty: Duty) {
    this.duty = duty
    this.spares = Array(Math.max(0, duty.count - 1)).fill(0)
  }
  at(time: number): number {
    return Math.max(0, 1 - (time - this.since) / this.duty.life)
  }
  /** When it is down to the level at which the robot goes, and when it is empty. */
  get low() {
    return this.since + this.duty.life * (1 - this.duty.low)
  }
  get empty() {
    return this.since + this.duty.life
  }
  private note(time: number, level = this.at(time)) {
    if (level === 0 && this.curve.at(-1)![1] > 0) this.curve.push([this.empty, 0])
    this.curve.push([time, level])
  }
  /** The robot stands at the station from now on. Says when the swap or the charging begins, and when it is full. */
  serve(now: number): { begin: number; end: number } {
    const { way, swap, fill } = this.duty
    const toFill = (level: number) => (1 - level) * fill
    let [begin, end] = [now, now]
    if (way === 'charge' || !this.spares.length) {
      // With one battery only, a swap is to take it out, to charge it and to put it in again.
      this.note(now)
      end = now + toFill(this.at(now)) + (way === 'swap' ? swap : 0)
    } else {
      // It stays on until a spare one is ready. The old one goes to the charger when the swap is done.
      const next = this.spares.indexOf(Math.min(...this.spares))
      begin = Math.max(now, this.spares[next])
      end = begin + swap
      const left = this.at(begin)
      this.note(begin)
      this.note(end, left)
      this.spares[next] = end + toFill(left)
    }
    this.curve.push([end, 1])
    this.since = end
    return { begin, end }
  }
  /** Switched off for a while: it stays as full as it is. */
  off(from: number, to: number) {
    const level = this.at(from)
    this.note(from)
    this.since += to - from
    this.curve.push([to, level])
  }
  /** Switched off from now on, or the run is over. */
  finish(now: number, off = false) {
    if (now > this.curve.at(-1)![0]) this.note(now)
    if (off) this.curve.push([Infinity, this.at(now)])
  }
}
