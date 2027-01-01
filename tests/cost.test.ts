/** Cost and payback, against sums by hand. Every price here is invented and only there for the sums. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { breakEven, byHand, cheaper, costOf, missingFor, problemOf, reached, sideCost } from '../src/cell/cost.ts'
import type { Plant } from '../src/cell/cost.ts'
import { exampleCost, parseNumber, withExamples, withField } from '../src/cell/costFields.ts'
import type { Cost } from '../src/cell/costFields.ts'
import { rangesText, costSentence, missingText, money, perBoxMoney, versusText, paybackText } from '../src/cell/costWords.ts'
import { sideInput } from '../src/cell/sides.ts'
import type { Side } from '../src/cell/compare.ts'
import { examples } from '../src/cell/examples.ts'
import { manyShifts, leanOf } from '../src/cell/many.ts'
import { keyOf, relined } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'

const need = (n: number): Cost => ({
  currency: 'EUR',
  common: { need: n, shifts: 2, days: 230, kwh: 0.2, pace: 250, rate: 30 },
  robots: {
    ur10e: { price: 45000, tool: 5000, install: 30000, years: 8, care: 4000, power: 0.4 },
    apollo: { price: 100000, tool: 0, install: 20000, years: 8, care: 10000, power: 0.5, battery: 0 },
  },
})
const arm: Plant = { who: 'ur10e', boxes: 1570, each: null }
const apollo: Plant = { who: 'apollo', boxes: 489, each: null }
const HOURS = 8

describe('the first check case: 1,500 boxes per shift', () => {
  const cost = need(1500)
  it('by hand', () => {
    // 1,500 x 2 x 230 = 690,000 boxes. 690,000 / 250 x 30 = 82,800. Over the boxes: 0.12.
    const hand = byHand(cost)!
    expect(hand.boxes).toBe(690000)
    expect(hand.perYear).toBeCloseTo(82800, 6)
    expect(hand.perBox).toBeCloseTo(0.12, 9)
    expect(hand.hours).toBeCloseTo(2760, 6)
  })
  it('one UR10e', () => {
    // 80,000 / 8 + 4,000 + 0.4 x 8 x 2 x 230 x 0.20 = 10,000 + 4,000 + 294.40.
    const s = sideCost(cost, arm, HOURS)!
    expect([s.robots, s.invest]).toEqual([1, 80000])
    expect(s.energy).toBeCloseTo(294.4, 6)
    expect(s.perYear).toBeCloseTo(14294.4, 6)
    expect(s.perBox!.toFixed(4)).toBe('0.0207')
    // 80,000 / (82,800 - 4,294.40) = 1.019.
    expect(s.payback).toMatchObject({ kind: 'in' })
    expect(s.payback!.years!.toFixed(2)).toBe('1.02')
  })
  it('four of Apollo, which do not pay back in their life', () => {
    // 1,500 / 489 = 3.07, so 4. Each: 120,000 / 8 + 10,000 + 0.5 x 3,680 x 0.20 = 25,368. Four: 101,472.
    const s = sideCost(cost, apollo, HOURS)!
    expect([s.robots, s.invest]).toEqual([4, 480000])
    expect(s.perYear).toBeCloseTo(101472, 6)
    expect(s.perBox!.toFixed(4)).toBe('0.1471')
    // 480,000 / (82,800 - 4 x 10,368) = 480,000 / 41,328 = 11.61 years, longer than 8.
    expect(s.payback).toMatchObject({ kind: 'late' })
    expect(s.payback!.years!.toFixed(1)).toBe('11.6')
  })
  it('the break-even price of Apollo: none against the arm, 62,656 against work by hand', () => {
    // Against the arm: 14,294.40 / 4 - 10,368 is below zero before any price.
    const free = breakEven(cost, apollo, HOURS, sideCost(cost, arm, HOURS)!.perYear!)!
    expect(free).toBeLessThan(0)
    // By hand: (82,800 / 4 - 10,368) x 8 - 20,000.
    expect(breakEven(cost, apollo, HOURS, byHand(cost)!.perYear)).toBeCloseTo(62656, 6)
  })
})

describe('the second check case: 450 boxes per shift', () => {
  const cost = need(450)
  it('by hand, one UR10e and one Apollo', () => {
    // 207,000 boxes. 207,000 / 250 x 30 = 24,840.
    expect(byHand(cost)!.perYear).toBeCloseTo(24840, 6)
    expect(byHand(cost)!.perBox).toBeCloseTo(0.12, 9)
    const [u, a] = [sideCost(cost, arm, HOURS)!, sideCost(cost, apollo, HOURS)!]
    expect([u.robots, a.robots]).toEqual([1, 1])
    expect([u.perYear, a.perYear].map((v) => v!.toFixed(2))).toEqual(['14294.40', '25368.00'])
    expect([u.perBox, a.perBox].map((v) => v!.toFixed(4))).toEqual(['0.0691', '0.1226'])
    // 80,000 / (24,840 - 4,294.40) and 120,000 / (24,840 - 10,368).
    expect([u.payback!.years, a.payback!.years].map((v) => v!.toFixed(2))).toEqual(['3.89', '8.29'])
    expect([u.payback!.kind, a.payback!.kind]).toEqual(['in', 'late'])
  })
  it('the break-even price of Apollo: 11,411.20 against the arm, 95,776 against work by hand', () => {
    // (14,294.40 - 10,368) x 8 - 20,000 and (24,840 - 10,368) x 8 - 20,000.
    expect(breakEven(cost, apollo, HOURS, sideCost(cost, arm, HOURS)!.perYear!)).toBeCloseTo(11411.2, 6)
    expect(breakEven(cost, apollo, HOURS, byHand(cost)!.perYear)).toBeCloseTo(95776, 6)
  })
  it('at the break-even price one box costs the same', () => {
    const price = breakEven(cost, apollo, HOURS, sideCost(cost, arm, HOURS)!.perYear!)!
    const same = withField(cost, 'apollo', 'price', price)
    expect(sideCost(same, apollo, HOURS)!.perBox).toBeCloseTo(sideCost(cost, arm, HOURS)!.perBox!, 12)
  })
})

describe('robots that are needed', () => {
  const robots = (n: number, boxes: number) => sideCost(need(n), { ...arm, boxes }, HOURS)!.robots
  it('are rounded up, and not by the last digit of a division', () => {
    expect([robots(1570, 1570), robots(1571, 1570), robots(1, 1570), robots(3 * 488.9, 488.9)]).toEqual([1, 2, 1, 3])
  })
  it('do not get cheaper per box by making more than is needed', () => {
    // One robot either way, and the extra boxes are worth nothing.
    const at = (boxes: number) => sideCost(need(450), { ...arm, boxes }, HOURS)!.perBox
    expect(at(900)).toBe(at(450))
  })
  it('say nothing when a robot makes no box at all', () => expect(sideCost(need(450), { ...arm, boxes: 0 }, HOURS)!.robots).toBeNull())
  it('reach the boxes in some of the shifts only', () => {
    const each = [...Array<number>(150).fill(500), ...Array<number>(50).fill(300)]
    expect([reached(each, 1, 300), reached(each, 1, 301), reached(each, 1, 501)]).toEqual([200, 150, 0])
    // Two robots: 1,000 when both have a good shift, 0.75 x 0.75 = 56 %, and 800 or more when at least one has: 94 %.
    expect(reached(each, 2, 1000)! / 200).toBeCloseTo(0.5625, 1)
    expect(reached(each, 2, 800)! / 200).toBeCloseTo(0.9375, 1)
    expect(reached(each, 2, 600)).toBe(200)
    // The order is our own, so it is the same every time.
    expect(reached(each, 7, 3100)).toBe(reached(each, 7, 3100))
  })
})

describe('payback', () => {
  it('never comes when nothing is saved', () => {
    const cost = withField(need(450), 'ur10e', 'care', 30000)
    expect(sideCost(cost, arm, HOURS)!.payback).toEqual({ kind: 'never', years: null })
  })
  it('is in the life up to the last day of it', () => {
    // 24,840 - running 10,368 = 14,472 per year. Eight years of that is the price of everything.
    const cost = withField(need(450), 'apollo', 'price', 14472 * 8 - 20000)
    expect(sideCost(cost, apollo, HOURS)!.payback).toMatchObject({ kind: 'in' })
  })
})

describe('an empty field', () => {
  const drop = (cost: Cost, who: 'ur10e' | 'apollo', field: 'price' | 'battery' | 'years') => withField(cost, who, field, undefined)
  it('is not zero: what needs it has no result, and it is named', () => {
    const cost = drop(need(450), 'apollo', 'price')
    const s = sideCost(cost, apollo, HOURS)!
    expect([s.perYear, s.perBox, s.invest, s.payback]).toEqual([null, null, null, null])
    expect(s.robots).toBe(1)
    expect(missingFor(cost, 'apollo')).toEqual([{ who: 'apollo', field: 'price' }])
    expect(missingFor(cost, 'ur10e')).toEqual([])
    const free = withField(cost, 'apollo', 'price', 0)
    expect(sideCost(free, apollo, HOURS)!.perYear).toBeCloseTo(20000 / 8 + 10368, 6)
  })
  it('of the price leaves the break-even price, which does not need it', () => {
    const cost = drop(need(450), 'apollo', 'price')
    expect(breakEven(cost, apollo, HOURS, byHand(cost)!.perYear)).toBeCloseTo(95776, 6)
    expect(breakEven(drop(cost, 'apollo', 'battery'), apollo, HOURS, byHand(cost)!.perYear)).toBeNull()
  })
  it('of a battery is only asked for where there is one', () => {
    expect(missingFor(drop(need(450), 'apollo', 'battery'), 'apollo')).toEqual([{ who: 'apollo', field: 'battery' }])
    expect(missingFor({ currency: 'EUR', common: need(450).common, robots: {} }, 'ur10e').map((m) => m.field)).toEqual(['price', 'tool', 'install', 'years', 'care', 'power'])
  })
  it('is said in words', () => {
    const cost = drop(drop(need(450), 'apollo', 'price'), 'ur10e', 'years')
    expect(missingText([...missingFor(cost, 'ur10e'), ...missingFor(cost, 'apollo')])).toBe('Missing: the years of use of the UR10e; the price of Apollo.')
    expect(missingText(missingFor({ ...cost, robots: {} }, 'apollo'))).toBe('Missing: the price, the tool, the installation, the years of use, the maintenance, the average power and the batteries of Apollo.')
    expect(missingText(missingFor({ currency: 'EUR', common: {}, robots: need(1).robots }, null))).toBe('Missing: the boxes needed per shift, the shifts per day, the days per year, the boxes per hour by hand, the cost per hour by hand.')
  })
})

describe('shifts that do not fit into a day', () => {
  it('give no result but a sentence', () => {
    const cost = { ...need(450), common: { ...need(450).common, shifts: 3 } }
    expect(problemOf(cost, 8)).toBeNull()
    expect(problemOf(cost, 10)).toBe('3 shifts of 10 h do not fit into a day.')
    expect(sideCost(cost, arm, 10)!.perYear).toBeNull()
    expect(byHand(cost)).not.toBeNull()
  })
})

describe('from how many boxes each way is cheaper', () => {
  const cost = need(1500)
  const at = (plant: Plant) => costOf(cost, plant, HOURS)!
  const hand = costOf(cost, null, HOURS)!
  it('the cost of one box goes down, and jumps with every further robot', () => {
    expect(at(apollo)(489)).toBeCloseTo(25368 / (489 * 460), 12)
    expect(at(apollo)(490)).toBeCloseTo((2 * 25368) / (490 * 460), 12)
    expect(at(arm)(1500)).toBeCloseTo(sideCost(cost, arm, HOURS)!.perBox!, 12)
    expect([hand(1), hand(5000)].map((v) => v.toFixed(6))).toEqual(['0.120000', '0.120000'])
  })
  it('the UR10e from 259 boxes, Apollo only where its robots are well used', () => {
    // 14,294.40 / 460 / 0.12 = 258.95, and 25,368 / 460 / 0.12 = 459.57 for every one of Apollo.
    expect(cheaper(at(arm), hand, 2000)).toEqual([[259, 2000]])
    expect(cheaper(at(apollo), hand, 2000)).toEqual([[460, 489], [920, 978], [1379, 1467], [1839, 1956]])
    expect(cheaper(at(apollo), at(arm), 2000)).toEqual([])
    expect(rangesText('the UR10e', 'work by hand', [[259, 2000]], 2000)).toBe('From 259 boxes per shift the UR10e costs less than work by hand.')
    expect(rangesText('Apollo', 'work by hand', [[460, 489], [920, 978], [1379, 1467], [1839, 1956]], 2000)).toBe('Up to 2,000 boxes per shift, Apollo costs less than work by hand only at 460 to 489, 920 to 978, 1,379 to 1,467 and 1,839 to 1,956, where each robot has enough to do.')
    expect(rangesText('the G1', 'work by hand', [[1, 2], [4, 4], [6, 7], [9, 9], [11, 12], [14, 15]], 20)).toBe('Up to 20 boxes per shift, the G1 costs less than work by hand only at 1 to 2, 4, 6 to 7, 9, 11 to 12 and so on, where each robot has enough to do.')
    expect(rangesText('Apollo', 'the UR10e', [], 2000)).toBe('Up to 2,000 boxes per shift Apollo never costs less than the UR10e.')
  })
})

describe('words and numbers', () => {
  it('writes money with its sign, and a price per box with four digits', () => {
    expect([money(14294.4, 'EUR'), money(14294.4, 'USD'), money(14294.4, 'SEK')]).toEqual(['€14,294', '$14,294', '14,294 kr'])
    expect([perBoxMoney(0.020716, 'EUR'), perBoxMoney(0.12, 'SEK'), perBoxMoney(3.456, 'USD')]).toEqual(['€0.0207', '0.1200 kr', '$3.46'])
  })
  it('makes the sentence at the top from the results only', () => {
    const cost = need(1500)
    const [u, a] = [sideCost(cost, arm, HOURS)!, sideCost(cost, apollo, HOURS)!]
    expect(costSentence(cost, [u, a], byHand(cost))).toBe('For 1,500 boxes per shift, one box costs €0.0207 with 1 UR10e, €0.1471 with 4 Apollo robots and €0.1200 by hand.')
    expect(costSentence(withField(cost, 'apollo', 'price', undefined), [u, sideCost(withField(cost, 'apollo', 'price', undefined), apollo, HOURS)!], byHand(cost))).toBe('For 1,500 boxes per shift, one box costs €0.0207 with 1 UR10e and €0.1200 by hand.')
    expect(costSentence(cost, [], null)).toBeNull()
  })
  it('says what payback and break-even mean, and never a negative price', () => {
    const cost = need(1500)
    expect(paybackText(sideCost(cost, arm, HOURS)!.payback!, 8)).toEqual(['1.02 years', 'within its 8 years of use'])
    expect(paybackText(sideCost(cost, apollo, HOURS)!.payback!, 8)).toEqual(['Not in its life', 'it would take 11.6 years, and it is used for 8'])
    expect(paybackText({ kind: 'never', years: null }, 8)).toEqual(['Never', 'it saves nothing against work by hand'])
    expect(versusText(-54355, 'the arm', 'EUR')).toBe('Here it costs more than the arm even if the robot itself were free.')
    expect(versusText(62656, 'work by hand', 'EUR')).toBe('At €62,656 it costs the same as work by hand.')
    expect(versusText(0.2, 'the arm', 'EUR')).toBe('Here it costs the same as the arm only if the robot itself were free.')
    for (const v of [-1, -1e-9 - 0.5, -1e9]) expect(versusText(v, 'the arm', 'EUR')).not.toMatch(/[-−]\D?\d/)
  })
})

describe('numbers that are typed', () => {
  it('may have points, commas or spaces between the thousands', () => {
    for (const t of ['45000', '45,000', '45.000', '45 000', '€45,000', '45,000.00', '45.000,00', '45 000 kr']) expect(parseNumber(t, false), t).toBe(45000)
    expect([parseNumber('1,250,000', false), parseNumber('30.5', false), parseNumber('30,5', false), parseNumber('0', false)]).toEqual([1250000, 30.5, 30.5, 0])
  })
  it('keep three digits behind the point where small numbers belong', () => {
    expect([parseNumber('0.125', true), parseNumber('0,125', true), parseNumber('1.250', true), parseNumber('0.125', false)]).toEqual([0.125, 0.125, 1.25, 0.125])
  })
  it('are empty when nothing is left, and no number when they are none', () => {
    expect([parseNumber('', false), parseNumber('  ', false)]).toEqual([undefined, undefined])
    for (const t of ['abc', '1e9', '--5', '-5', '1.2.3', '1,2,3', '12,34,567']) expect(parseNumber(t, false), t).toBeNull()
  })
})

describe('example numbers', () => {
  it('fill only what is empty, and every one of them is marked', () => {
    const own = withField(withField({ currency: 'EUR', common: {}, robots: {} }, 'apollo', 'price', 70000), null, 'need', 900)
    const full = withExamples(own, ['ur10e', 'apollo'])
    expect([full.robots.apollo!.price, full.common.need]).toEqual([70000, 900])
    expect(full.robots.ur10e!.price).toBe(exampleCost.arm.price)
    expect(full.example).not.toContain('apollo.price')
    expect(full.example).not.toContain('need')
    expect(full.example).toContain('ur10e.price')
    expect(missingFor(full, 'ur10e')).toEqual([])
    expect(missingFor(full, 'apollo')).toEqual([])
  })
  it('lose the mark one by one, when a number of your own takes the place', () => {
    let cost = withExamples({ currency: 'EUR', common: {}, robots: {} }, ['ur10e', 'apollo'])
    const all = [...cost.example!]
    expect(all.length).toBe(6 + 6 + 7)
    for (const key of all) {
      const [who, field] = key.includes('.') ? key.split('.') : [null, key]
      expect(cost.example).toContain(key)
      cost = withField(cost, who as never, field as never, 1)
    }
    expect(cost).not.toHaveProperty('example')
  })
  it('are the same for every arm and for every humanoid, so that they say nothing about a product', () => {
    const full = withExamples({ currency: 'EUR', common: {}, robots: {} }, ['ur5e', 'panda', 'g1', 'apollo'])
    expect(full.robots.ur5e).toEqual(full.robots.panda)
    expect(full.robots.g1).toEqual(full.robots.apollo)
  })
  it('are the numbers of the first check case', () => expect(withExamples({ currency: 'EUR', common: {}, robots: {} }, ['ur10e', 'apollo'])).toMatchObject(need(1500)))
})

describe('with the ninth example and its 200 shifts', () => {
  const { cell } = examples.find((e) => e.id === 'humanoid-or-arm')!
  const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
  const plant = (who: 'ur10e' | 'apollo', seed = 1, count?: number): Plant => {
    const { side } = stored.sides!.find((s) => s.key === keyOf(sideInput(cell, who, true)!))! as unknown as { side: Side }
    const many = manyShifts(leanOf(relined(side.kit!, { ...side.kit!.layout.line, faults: { seed, shift: 1, robot: { between: 8, repair: 30 } } })), count)
    return { who, boxes: many.boxes, each: many.shifts.map((s) => s.boxes) }
  }
  const [u, a] = [plant('ur10e'), plant('apollo')]
  it('one UR10e reaches 1,500 boxes in about 85 % of them, although its average is higher', () => {
    expect(Math.round(u.boxes)).toBe(1570)
    const s = sideCost(need(1500), u, HOURS)!
    expect(s.robots).toBe(1)
    console.log(`UR10e reaches 1,500 in ${s.reached} of 200 shifts, Apollo x ${sideCost(need(1500), a, HOURS)!.robots} in ${sideCost(need(1500), a, HOURS)!.reached}`)
    expect(s.reached! / 200).toBeGreaterThan(0.8)
    expect(s.reached! / 200).toBeLessThan(0.9)
  })
  it('several robots in shifts of their own, against robots that are run one by one', () => {
    // Four of Apollo with a seed each, 2,000 shifts, and the same from the 200 shifts that the page has.
    const four = [11, 12, 13, 14].map((seed) => plant('apollo', seed, 2000).each!)
    for (const n of [1900, 1950, 1980]) {
      const real = four[0].filter((_, i) => four.reduce((sum, e) => sum + e[i], 0) >= n).length / 2000
      const ours = reached(a.each!, 4, n)! / 200
      expect(Math.abs(real - ours), `${n}: ${real} and ${ours}`).toBeLessThan(0.1)
    }
  })
})
