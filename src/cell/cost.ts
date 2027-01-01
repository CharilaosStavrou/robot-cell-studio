/**
 * What the work costs with each robot and by hand, from numbers that the user has typed in. Only
 * sums that fit on a piece of paper: no interest, no taxes, nothing that is sold at the end. Each
 * robot works in its own copy of the cell, so several of them do not get in each other's way.
 */
import { SHIFTS, numbers } from './faults.ts'
import { COMMON, ownOf } from './costFields.ts'
import type { Common, Cost, Own } from './costFields.ts'
import type { Many } from './many.ts'
import type { Doer } from './sides.ts'

/** What is known of a robot: good boxes in a shift on average, and in each of the shifts when something can break down. */
export interface Plant {
  who: Doer
  boxes: number
  each: readonly number[] | null
}
/** Only good boxes count. `many` are the shifts that the average is made of, or null when every shift is the same. */
export const plantOf = (who: Doer, boxes: number, many: Pick<Many, 'shifts'> | null, scrap = 0): Plant => ({ who, boxes: boxes * (1 - scrap), each: many && many.shifts.map((s) => s.boxes * (1 - scrap)) })
export interface Missing {
  who: Doer | null
  field: Common | Own
}
/** `in` its years of use, `late` after them, or `never`, because nothing is saved. */
export interface Payback {
  kind: 'in' | 'late' | 'never'
  years: number | null
}
/** Everything about one robot. What needs an empty field is null. */
export interface SideCost {
  who: Doer
  /** So many robots on average make the boxes that are needed, and in so many of the shifts they do. */
  robots: number | null
  reached: number | null
  /** All robots together: what is paid once, and per year the energy, all that it costs to run them, and everything. */
  invest: number | null
  energy: number | null
  running: number | null
  perYear: number | null
  perBox: number | null
  /** Against work by hand. */
  payback: Payback | null
}
export interface HandCost {
  /** Boxes and hours of work in a year. */
  boxes: number
  hours: number
  perYear: number
  perBox: number
}

/** More robots than this are no first calculation any more. */
const MOST = 1000
const SHARED: readonly Common[] = ['need', 'shifts', 'days', 'kwh']
const HAND: readonly Common[] = ['need', 'shifts', 'days', 'pace', 'rate']
const empty = (cost: Cost, fields: readonly Common[]): Missing[] => (Object.keys(COMMON) as Common[]).flatMap((field) => (fields.includes(field) && cost.common[field] === undefined ? [{ who: null, field }] : []))
/** The fields that are empty and that the cost of a robot, or of work by hand, needs. */
export const missingFor = (cost: Cost, who: Doer | null): Missing[] =>
  who ? [...empty(cost, SHARED), ...ownOf(who).flatMap((field) => (cost.robots[who]?.[field] === undefined ? [{ who, field }] : []))] : empty(cost, HAND)

const hoursText = (h: number) => `${Number(h.toFixed(1))} h`
/** What makes no sense, in a sentence, or null. */
export function problemOf({ common: { shifts } }: Cost, hours: number): string | null {
  return shifts !== undefined && shifts * hours > 24 + 1e-9 ? `${shifts} shifts of ${hoursText(hours)} do not fit into a day.` : null
}
const perYearOf = ({ common: { need, shifts, days } }: Cost, each = need) => each! * shifts! * days!

/** Work by hand. Only the hours that are needed count, and not whole people. */
export function byHand(cost: Cost): HandCost | null {
  if (missingFor(cost, null).length) return null
  const boxes = perYearOf(cost)
  const hours = boxes / cost.common.pace!
  const perYear = hours * cost.common.rate!
  return { boxes, hours, perYear, perBox: perYear / boxes }
}

/** Robots for so many boxes. A last digit of a division is no further robot. */
const robotsFor = (need: number, boxes: number) => (boxes > 0 ? Math.max(1, Math.ceil(need / boxes - 1e-9)) : null)
/**
 * In how many of the shifts so many robots together make the boxes that are needed. Each robot has
 * good and bad shifts of its own, so each of them goes through the same shifts in another order.
 */
export function reached(each: readonly number[], robots: number, need: number): number | null {
  if (robots > MOST) return null
  const sum = [...each]
  for (let k = 1; k < robots; k++) {
    const next = numbers(SHIFTS, k)
    const order = each.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    order.forEach((from, i) => (sum[i] += each[from]))
  }
  return sum.filter((n) => n >= need - 1e-9).length
}

/** One robot without its price: what it costs per year to run it. */
const runOf = ({ common, robots }: Cost, who: Doer, hours: number) => {
  const own = robots[who]!
  const energy = own.power! * hours * common.shifts! * common.days! * common.kwh!
  return { energy, running: own.care! + energy + (own.battery ?? 0) }
}
export function sideCost(cost: Cost, { who, boxes, each }: Plant, hours: number): SideCost {
  const { need } = cost.common
  const robots = need === undefined ? null : robotsFor(need, boxes)
  const none: SideCost = { who, robots, reached: robots && each ? reached(each, robots, need!) : null, invest: null, energy: null, running: null, perYear: null, perBox: null, payback: null }
  if (!robots || missingFor(cost, who).length || problemOf(cost, hours)) return none
  const { price, tool, install, years } = cost.robots[who]!
  const one = runOf(cost, who, hours)
  const invest = robots * (price! + tool! + install!)
  const running = robots * one.running
  const perYear = invest / years! + running
  const hand = byHand(cost)
  const saved = hand && hand.perYear - running
  const back = saved && invest / saved
  return {
    ...none, invest, energy: robots * one.energy, running, perYear, perBox: perYear / perYearOf(cost),
    payback: saved === null ? null : saved <= 0 ? { kind: 'never', years: null } : { kind: back! > years! * (1 + 1e-9) ? 'late' : 'in', years: back! },
  }
}

/** The price of the robot itself at which the work costs as much per year as in another way. Below zero there is no such price. */
export function breakEven(cost: Cost, { who, boxes }: Plant, hours: number, perYear: number): number | null {
  const robots = cost.common.need === undefined ? null : robotsFor(cost.common.need, boxes)
  if (!robots || missingFor(cost, who).some((m) => m.field !== 'price') || problemOf(cost, hours)) return null
  const { tool, install, years } = cost.robots[who]!
  return (perYear / robots - runOf(cost, who, hours).running) * years! - tool! - install!
}

/** What one box costs for any number of them that is needed: with a robot, or by hand for null. */
export function costOf(cost: Cost, plant: Plant | null, hours: number): ((need: number) => number) | null {
  const one = { ...cost, common: { ...cost.common, need: 1 } }
  if (!plant) {
    const hand = byHand(one)
    return hand && (() => hand.perBox)
  }
  // One robot makes one box here, so this is the cost of one robot per year.
  const { perYear } = sideCost(one, { ...plant, each: null }, hours)
  return perYear === null ? null : (need) => (robotsFor(need, plant.boxes)! * perYear) / perYearOf(cost, need)
}
/** From how many boxes to how many the first way costs less than the second one. */
export function cheaper(one: (need: number) => number, other: (need: number) => number, most: number): [number, number][] {
  const out: [number, number][] = []
  for (let x = 1; x <= most; x++) {
    if (one(x) >= other(x) * (1 - 1e-12)) continue
    const last = out.at(-1)
    if (last?.[1] === x - 1) last[1] = x
    else out.push([x, x])
  }
  return out
}
