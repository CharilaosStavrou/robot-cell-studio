/**
 * The numbers of the cost calculation: which fields there are, what may stand in them, and how
 * they are read from a file. No price comes from us. A field that is empty stays empty, because
 * nothing is not the same as zero.
 */
import { robotIds } from '../robots/models.ts'
import { HUMANOIDS, isHumanoid } from './items.ts'
import type { Kind } from './items.ts'
import type { Doer } from './sides.ts'

export type Currency = 'EUR' | 'SEK' | 'USD'
export const currencies: readonly Currency[] = ['EUR', 'SEK', 'USD']
type Range = readonly [low: number, high: number, whole?: true]
/** The same for every way to do the work: what is needed, the shifts, the energy, and work by hand. */
export const COMMON = { need: [1, 100_000, true], shifts: [1, 24, true], days: [1, 366, true], kwh: [0, 1000], pace: [0.1, 100_000], rate: [0, 1_000_000] } as const satisfies Record<string, Range>
/** For each robot: three prices that are paid once, the years of use, and what it costs per year. */
export const OWN = { price: [0, 1e9], tool: [0, 1e9], install: [0, 1e9], years: [0.1, 50], care: [0, 1e9], power: [0, 1000], battery: [0, 1e9] } as const satisfies Record<string, Range>
export type Common = keyof typeof COMMON
export type Own = keyof typeof OWN
/** An arm runs on a cable, so nobody asks for its batteries. */
export const ownOf = (who: Doer) => (Object.keys(OWN) as Own[]).filter((f) => f !== 'battery' || isHumanoid(who as Kind))

export interface Cost {
  currency: Currency
  /** Money per hour and per kWh, hours and boxes. */
  common: Partial<Record<Common, number>>
  /** Money, years and kilowatts. */
  robots: Partial<Record<Doer, Partial<Record<Own, number>>>>
  /** The fields that still hold an example number: "need", or "apollo.price". */
  example?: string[]
}
export const noCost: Cost = { currency: 'EUR', common: {}, robots: {} }
/** Nothing typed in and the usual currency is the same as no word about cost. */
export const tidy = (cost: Cost): Cost | undefined => {
  const robots = Object.fromEntries(Object.entries(cost.robots).filter(([, own]) => Object.keys(own).length))
  return Object.keys(cost.common).length || Object.keys(robots).length || cost.currency !== noCost.currency ? { ...cost, robots } : undefined
}
export const keyOfField = (who: Doer | null, field: Common | Own) => (who ? `${who}.${field}` : field)
const valueOf = (cost: Cost, who: Doer | null, field: Common | Own): number | undefined => (who ? cost.robots[who]?.[field as Own] : cost.common[field as Common])

/** The same numbers with another one in one field, or with that field empty. It is a number of the user then, and no example any more. */
export function withField(cost: Cost, who: Doer | null, field: Common | Own, value: number | undefined): Cost {
  const put = <T extends object>(list: T | undefined) => {
    const { [field as keyof T]: _, ...rest } = list ?? ({} as T)
    return value === undefined ? rest : { ...rest, [field]: value }
  }
  const { example, ...own } = cost
  const left = (example ?? []).filter((k) => k !== keyOfField(who, field))
  return { ...own, ...(who ? { robots: { ...cost.robots, [who]: put(cost.robots[who]) } } : { common: put(cost.common) }), ...(left.length && { example: left }) }
}

/** Round and invented. Every arm has the same ones and every humanoid too, so that they say nothing about a product. */
export const exampleCost = {
  common: { need: 1500, shifts: 2, days: 230, kwh: 0.2, pace: 250, rate: 30 },
  arm: { price: 45_000, tool: 5_000, install: 30_000, years: 8, care: 4_000, power: 0.4 },
  humanoid: { price: 100_000, tool: 0, install: 20_000, years: 8, care: 10_000, power: 0.5, battery: 0 },
} as const satisfies Record<string, Partial<Record<Common | Own, number>>>
/** Fills what is empty, and marks it. */
export function withExamples(cost: Cost, robots: readonly Doer[]): Cost {
  let out = cost
  const marks = [...(cost.example ?? [])]
  const fill = (who: Doer | null, list: Partial<Record<Common | Own, number>>) => {
    for (const [field, value] of Object.entries(list) as [Common | Own, number][]) {
      if (valueOf(out, who, field) !== undefined) continue
      out = withField(out, who, field, value)
      marks.push(keyOfField(who, field))
    }
  }
  fill(null, exampleCost.common)
  for (const who of robots) fill(who, isHumanoid(who as Kind) ? exampleCost.humanoid : exampleCost.arm)
  return marks.length ? { ...out, example: marks } : out
}
/** Does anything that counts for these robots still hold an example number? */
export const usesExample = (cost: Cost, robots: readonly Doer[]) => (cost.example ?? []).some((k) => !k.includes('.') || robots.some((r) => k.startsWith(`${r}.`)))

/**
 * Reads the numbers from a file or a link. A number that is none, or that is out of its range, is
 * left out, so that the app asks for it: a wrong price would be worse than a missing one. Without
 * a currency that the app knows, no number means anything.
 */
export function readCost(v: unknown): Cost | undefined {
  const isFields = (o: unknown): o is Record<string, unknown> => typeof o === 'object' && o !== null && !Array.isArray(o)
  if (!isFields(v) || !currencies.includes(v.currency as Currency)) return undefined
  const list = <K extends string>(from: unknown, fields: readonly K[], ranges: Record<K, Range>) =>
    Object.fromEntries(
      fields.flatMap((f) => {
        const [low, high, whole] = ranges[f]
        const n = isFields(from) && Object.hasOwn(from, f) ? from[f] : undefined
        return typeof n === 'number' && n >= low && n <= high && (!whole || Number.isInteger(n)) ? [[f, n]] : []
      }),
    ) as Partial<Record<K, number>>
  const { robots } = v
  const cost: Cost = {
    currency: v.currency as Currency,
    common: list(v.common, Object.keys(COMMON) as Common[], COMMON),
    robots: Object.fromEntries(
      [...robotIds, ...HUMANOIDS].flatMap((who) => {
        const own = isFields(robots) && Object.hasOwn(robots, who) ? list(robots[who], ownOf(who), OWN) : {}
        return Object.keys(own).length ? [[who, own]] : []
      }),
    ),
  }
  const has = (k: unknown): k is string => {
    if (typeof k !== 'string') return false
    const [a, b] = k.split('.')
    return b === undefined ? Object.hasOwn(cost.common, a) : Object.hasOwn(cost.robots, a) && Object.hasOwn(cost.robots[a as Doer]!, b) && k === `${a}.${b}`
  }
  const example = Array.isArray(v.example) ? [...new Set(v.example.slice(0, 200).filter(has))] : []
  return tidy({ ...cost, ...(example.length && { example }) })
}

/**
 * A number as somebody types it: 45000, 45,000 or 45.000. With three digits after the only point or
 * comma it is a thousand, but not in a field for small numbers, such as the price of a kWh.
 * `undefined` is an empty field, and `null` is something that is no number.
 */
export function parseNumber(text: string, small: boolean): number | undefined | null {
  let t = text.trim().replace(/^[€$]\s*|\s*(€|\$|kr)$/g, '')
  if (!t) return undefined
  if (/^\d{1,3}([\s']\d{3})+([.,]\d+)?$/.test(t)) t = t.replace(/[\s']/g, '')
  if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return null
  const marks = t.replace(/\d/g, '')
  const last = marks.at(-1)
  if (!last) return Number(t)
  const groups = (sep: string, part: string) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(part)
  // Two kinds: the last one is the decimal point.
  if (marks.includes('.') && marks.includes(',')) {
    const other = last === '.' ? ',' : '.'
    const [front, back, more] = t.split(last)
    return more === undefined && groups(other, front) ? Number(`${front.replaceAll(other, '')}.${back || 0}`) : null
  }
  if (marks.length > 1) return groups(last, t) ? Number(t.replaceAll(last, '')) : null
  if (!small && /^[1-9]\d{0,2}[.,]\d{3}$/.test(t)) return Number(t.replace(last, ''))
  return Number(t.replace(',', '.'))
}
