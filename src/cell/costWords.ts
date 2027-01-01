/** The words around the cost. Every sentence is made from calculated numbers, and none of them claims a price. */
import { breakEven } from './cost.ts'
import type { HandCost, Missing, Payback, Plant, SideCost } from './cost.ts'
import { SHIFTS } from './faults.ts'
import type { Common, Cost, Currency, Own } from './costFields.ts'
import { nameOf } from './names.ts'
import type { Doer } from './sides.ts'
import { the } from './verdict.ts'

export const EXAMPLE = 'Example, not real prices'
const named = (who: Doer) => the({ who, name: nameOf(who) })
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

/** An amount that is written already, with the sign of its currency. */
export const signed = (text: string, currency: Currency) => (currency === 'SEK' ? `${text} kr` : `${currency === 'EUR' ? '€' : '$'}${text}`)
export const money = (v: number, currency: Currency) => signed(whole(v), currency)
/** A box often costs less than a cent, so four digits behind the point, until it costs as much as a coin. */
export const perBoxMoney = (v: number, currency: Currency) => signed(v >= 1 ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toFixed(4), currency)
const years = (v: number) => (v >= 100 ? whole(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2))
const usual = (v: number) => String(Number(v.toFixed(1)))

/** At the fields. */
export const labels: Record<Common | Own, string> = {
  need: 'Boxes needed per shift', shifts: 'Shifts per day', days: 'Days per year', kwh: 'Price per kWh', pace: 'Boxes per hour by hand', rate: 'Cost per hour by hand',
  price: 'Price of the robot', tool: 'Tool', install: 'Installation', years: 'Years of use', care: 'Maintenance per year', power: 'Average power, kW', battery: 'Batteries per year',
}
const common: Record<Common, string> = { need: 'the boxes needed per shift', shifts: 'the shifts per day', days: 'the days per year', kwh: 'the price per kWh', pace: 'the boxes per hour by hand', rate: 'the cost per hour by hand' }
const own: Record<Own, string> = { price: 'the price', tool: 'the tool', install: 'the installation', years: 'the years of use', care: 'the maintenance', power: 'the average power', battery: 'the batteries' }
export const listed = (parts: readonly string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? ''))
/** Names every empty field once. */
export function missingText(missing: readonly Missing[]): string {
  const all = [...new Set(missing.flatMap(({ who, field }) => (who ? [] : [common[field as Common]])))]
  const robots = [...new Set(missing.flatMap(({ who }) => (who ? [who] : [])))].map((r) => `${listed(missing.flatMap(({ who, field }) => (who === r ? [own[field as Own]] : [])))} of ${named(r)}`)
  return `Missing: ${[all.join(', '), ...robots].filter(Boolean).join('; ')}.`
}

/** So many robots, in words. */
export const robotsText = (n: number, who: Doer) => (n === 1 ? `1 ${nameOf(who)}` : `${whole(n)} ${nameOf(who)} robots`)
/** The sentence at the top. Ways without a result are not in it. */
export function costSentence({ common: { need }, currency }: Cost, sides: readonly SideCost[], hand: HandCost | null): string | null {
  const ways = [...sides.flatMap((s) => (s.perBox === null ? [] : [`${perBoxMoney(s.perBox, currency)} with ${robotsText(s.robots!, s.who)}`])), ...(hand ? [`${perBoxMoney(hand.perBox, currency)} by hand`] : [])]
  return ways.length ? `For ${whole(need!)} boxes per shift, one box costs ${listed(ways)}.` : null
}
/** What stands in bold, and a few words on it. */
export function paybackText({ kind, years: after }: Payback, life: number): [string, string] {
  if (kind === 'never') return ['Never', 'it saves nothing against work by hand']
  return kind === 'in' ? [`${years(after!)} years`, `within its ${usual(life)} years of use`] : ['Not in its life', `it would take ${years(after!)} years, and it is used for ${usual(life)}`]
}
/** The price at which the robot costs the same as another way, or that there is none. */
export function versusText(price: number, other: string, currency: Currency): string {
  if (price < 0) return `Here it costs more than ${other} even if the robot itself were free.`
  return Math.round(price) === 0 ? `Here it costs the same as ${other} only if the robot itself were free.` : `At ${money(price, currency)} it costs the same as ${other}.`
}

/** What stands in bold, and a few words on it. */
export type Entry = [strong: string, small?: string]
/** The table of the results: one entry for each side, and the last one for work by hand. A side that cannot do the job is null. */
export function costRows(cost: Cost, sides: readonly (SideCost | null)[], plants: readonly (Plant | null)[], hand: HandCost | null): [label: string, entries: Entry[]][] {
  const { currency, common: { need, shifts, days }, robots } = cost
  const cash = (v: number | null) => (v === null ? '–' : money(v, currency))
  const row = (label: string, side: (s: SideCost, p: Plant) => Entry, last: Entry = ['–']): [string, Entry[]] => [label, [...sides.map((s, i): Entry => (s ? side(s, plants[i]!) : ['–'])), last]]
  return [
    row('Needed', (s) => [s.robots === null ? '–' : robotsText(s.robots, s.who)], hand ? [`${usual(hand.hours / (shifts! * days!))} h of work`, 'in each shift'] : ['–']),
    row(`Shifts that reach ${need === undefined ? 'the boxes needed' : `${whole(need)} boxes`}`, (s, p) => {
      if (s.robots === null) return ['–']
      if (!p.each) return ['All', 'no breakdowns are set, so every shift is the same']
      return s.reached === null ? ['–'] : [`${s.reached} of ${p.each.length}`, `${usual((s.reached / p.each.length) * 100)}%${s.reached < p.each.length ? '. An average hides bad shifts' : ''}`]
    }),
    row('Paid once', (s) => [cash(s.invest), ...(s.invest === null ? [] : ['robot, tool and installation'])] as Entry),
    row('Cost per year', (s) => [cash(s.perYear), ...(s.perYear === null ? [] : [`${cash(s.running)} of that to run ${s.robots === 1 ? 'it' : 'them'}`])] as Entry, [cash(hand?.perYear ?? null)]),
    row('Cost per box', (s) => [s.perBox === null ? '–' : perBoxMoney(s.perBox, currency)], [hand ? perBoxMoney(hand.perBox, currency) : '–']),
    row('Payback', (s) => (s.payback ? paybackText(s.payback, robots[s.who]!.years!) : ['–'])),
  ]
}
/** What a humanoid may cost so that the work costs the same as with the arm, and as by hand. */
export function evenTexts(cost: Cost, plant: Plant, hours: number, arm: SideCost | undefined, hand: HandCost | null): string[] {
  return ([[arm?.perYear, 'the arm'], [hand?.perYear, 'work by hand']] as const).flatMap(([perYear, other]) => {
    const price = typeof perYear === 'number' ? breakEven(cost, plant, hours, perYear) : null
    return price === null ? [] : [versusText(price, other, cost.currency)]
  })
}

/** From how many boxes one way costs less than another one. `most` is where the looking ended. */
export function rangesText(one: string, other: string, ranges: readonly (readonly [number, number])[], most: number): string {
  const One = one.replace(/^t/, 'T').replace(/^w/, 'W')
  if (!ranges.length) return `Up to ${whole(most)} boxes per shift ${one} never costs less than ${other}.`
  const [[first, last]] = ranges
  if (ranges.length === 1 && last === most) return first === 1 ? `${One} costs less than ${other} at every number up to ${whole(most)} boxes per shift.` : `From ${whole(first)} boxes per shift ${one} costs less than ${other}.`
  const some = ranges.slice(0, 5).map(([a, b]) => (a === b ? whole(a) : `${whole(a)} to ${whole(b)}`))
  return `Up to ${whole(most)} boxes per shift, ${one} costs less than ${other} only at ${ranges.length > 5 ? `${some.join(', ')} and so on` : listed(some)}, where each robot has enough to do.`
}

/** How it is worked out, and what is not in it. `broken` is whether something can break down. */
export const costMethod = (broken: boolean): string[] => [
  'This is a first calculation and not an offer. Every number above was typed in or is marked as an example.',
  `Robots needed = boxes needed / average boxes of a shift${broken ? ' with breakdowns' : ''}, rounded up. Each robot works in its own copy of the cell, so robots do not get in each other's way in this calculation. What they could make beyond the boxes needed is worth nothing here.`,
  broken ? `An average hides bad shifts, so the table says in how many of the ${SHIFTS} shifts the boxes are reached. Several robots go through the same shifts, each in an order of its own.` : 'No breakdowns are set, so every shift makes the same number of boxes. With breakdowns, set above, you see in how many shifts the boxes are reached.',
  'Cost per year = (price + tool + installation) / years of use + maintenance + energy + batteries, times the number of robots. Energy = average power × hours of the planned shifts × price per kWh.',
  'Work by hand = boxes needed / boxes per hour × cost per hour. Only the hours that are needed count, not whole people.',
  'Payback = what is paid once / (cost by hand – cost of running the robots). There is no interest in it, and no taxes.',
]
