/** Cost on screen, drawn as text, and what files and links may say about it. */
import { readFileSync } from 'node:fs'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Side } from '../src/cell/compare.ts'
import { noCost, withExamples, withField } from '../src/cell/costFields.ts'
import type { Cost } from '../src/cell/costFields.ts'
import { lineOf, scaleOf, stepsOf, waysOf } from '../src/cell/costChart.ts'
import { examples } from '../src/cell/examples.ts'
import type { Faults } from '../src/cell/faults.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import { linkFor, readLink } from '../src/cell/share.ts'
import { sideCell, sideInput } from '../src/cell/sides.ts'
import type { Doer } from '../src/cell/sides.ts'
import { keyOf } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'
import { currentCell, startHistory, useCell } from '../src/state/cell.ts'
import { keyFor, useCompare } from '../src/state/compare.ts'
import { prepare } from '../src/state/shifts.ts'
import { useStudio } from '../src/state/store.ts'
import { worked } from '../src/state/worked.ts'
import { costFor } from '../src/state/costed.ts'
import { keepSide, storedSide } from '../src/state/stored.ts'

vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))
vi.mock('../src/scene/ComparePair.tsx', () => ({ ComparePair: () => null, lengthOf: () => 28800 }))
const { default: Compare } = await import('../src/ui/Compare.tsx')
const { cell } = examples.find((e) => e.id === 'humanoid-or-arm')!
const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
const side = (who: Doer): Side => ({ ...stored.sides!.find((s) => s.key === keyOf(sideInput(cell, who, true)!))!.side, cell: sideCell(cell, who, true) })
const sides = [side('ur10e'), side('apollo')]
const daily: Faults = { seed: 1, shift: 2, robot: { between: 8, repair: 30 } }
const full = withExamples(noCost, ['ur10e', 'apollo'])
const few = withField(full, null, 'need', 450)
const TAG = 'Example, not real prices'

let spy: ReturnType<typeof vi.spyOn>
beforeAll(() => {
  vi.stubGlobal('window', { innerWidth: 1440 })
  spy = vi.spyOn(React, 'useSyncExternalStore').mockImplementation(((_: unknown, look: () => unknown) => {
    const value = look()
    if (!Object.is(value, look())) throw new Error('This value is another one at every look')
    return value
  }) as typeof React.useSyncExternalStore)
  for (const s of sides) prepare(worked(s.kit!, null, daily).kit)
})
afterAll(() => {
  spy.mockRestore()
  vi.unstubAllGlobals()
})
const draw = (cost: Cost | undefined, faults: Faults | null = daily, pair: Side[] = sides) => {
  useCell.setState({ cost, line: cell.line })
  useCompare.setState({ cell, job: 'line', pair: [pair[0].robot, pair[1].robot], sides: Object.fromEntries(pair.map((s) => [keyFor(s.robot, true), s])), every: null, faults: faults ?? undefined, time: 0 })
  return renderToStaticMarkup(createElement(Compare))
}
const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
const show = (...a: Parameters<typeof draw>) => textOf(draw(...a))

describe('the cost in the comparison', () => {
  it('is closed and empty at first, and then still stands under "Not in this result"', () => {
    const html = draw(undefined)
    expect(html).toMatch(/<details><summary>Numbers and results<\/summary>/)
    const text = textOf(html)
    expect(text).toContain('Nothing is filled in. This app knows no prices: you type in your own.')
    expect(text).toContain('Cost. Neither the price nor the running cost.')
    expect(text).not.toContain(TAG)
    // No number stands in a field, not even a zero.
    expect([...html.matchAll(/placeholder="empty" value="([^"]*)"/g)].map((m) => m[1])).toEqual(Array(6 + 6 + 7).fill(''))
  })
  it('says the first check case, and marks every result as an example', () => {
    const text = show(full)
    expect(text).toContain(`For 1,500 boxes per shift, one box costs €0.0207 with 1 UR10e, €0.1471 with 4 Apollo robots and €0.1200 by hand. ${TAG}`)
    expect(text).toMatch(/Needed 1 UR10e 4 Apollo robots 6 h of work in each shift Shifts that reach 1,500 boxes 165 of 200 82\.5%\. An average hides bad shifts 200 of 200 100% – Paid once €80,000 robot, tool and installation €480,000/)
    expect(text).toContain('Cost per year €14,294 €4,294 of that to run it €101,472 €41,472 of that to run them €82,800 Cost per box €0.0207 €0.1471 €0.1200 Payback 1.02 years within its 8 years of use Not in its life it would take 11.6 years, and it is used for 8')
    expect(text).toContain(`Break-even price of Apollo ${TAG} Here it costs more than the arm even if the robot itself were free. At €62,656 it costs the same as work by hand.`)
    expect(text).toContain('From 259 boxes per shift the UR10e costs less than work by hand.')
    // At the sentence, the table, the break-even price and the chart.
    expect(text.split(TAG)).toHaveLength(5)
    expect(text).not.toContain('Neither the price nor the running cost')
  })
  it('says the second check case', () => {
    const text = show(few)
    expect(text).toContain('For 450 boxes per shift, one box costs €0.0691 with 1 UR10e, €0.1226 with 1 Apollo and €0.1200 by hand.')
    expect(text).toContain('Payback 3.89 years within its 8 years of use Not in its life it would take 8.29 years, and it is used for 8')
    expect(text).toContain('At €11,411 it costs the same as the arm. At €95,776 it costs the same as work by hand.')
  })
  it('says what is left out of the sums', () => {
    const text = show(full)
    for (const words of ['a first calculation and not an offer', "robots do not get in each other's way in this calculation", 'beyond the boxes needed is worth nothing', 'Only the hours that are needed count, not whole people', 'There is no interest in it']) expect(text).toContain(words)
  })
  it('names the empty field, and keeps "Cost" in the other list as long as one is empty', () => {
    const text = show(withField(full, 'apollo', 'care', undefined))
    expect(text).toContain('Missing: the maintenance of Apollo.')
    expect(text).toContain('one box costs €0.0207 with 1 UR10e and €0.1200 by hand.')
    expect(text).toContain('Neither the price nor the running cost')
  })
  it('gives no half of a result while a robot is still being worked out', () => {
    useCell.setState({ cost: full, line: cell.line })
    useCompare.setState({ cell, job: 'line', pair: ['ur10e', 'apollo'], sides: { [keyFor('ur10e', true)]: sides[0], apollo: { share: 0.4 } }, every: null, faults: daily, time: 0 })
    const text = textOf(renderToStaticMarkup(createElement(Compare)))
    expect(text).toContain('The result comes when both robots are worked out.')
    expect(text).not.toContain('one box costs')
  })
  it('has no mark when every number that counts is typed in', () => {
    const { example: _, ...own } = full
    expect(show(own)).not.toContain(TAG)
    // An example number of a robot that is not compared does not count here.
    expect(show({ ...own, robots: { ...own.robots, g1: { price: 1 } }, example: ['g1.price'] })).not.toContain(TAG)
    expect(show({ ...own, example: ['kwh'] })).toContain(TAG)
  })
  it('without breakdowns says that every shift is the same, and with other ones than the cell offers to keep them', () => {
    const calm = draw(full, null)
    expect(textOf(calm)).toContain('All no breakdowns are set, so every shift is the same')
    expect(calm).not.toContain('Keep them in the cell')
    expect(draw(full)).toContain('Keep them in the cell')
    // The same ones in another order, with another shift in the pictures, are the same.
    const [robot, belt] = [{ between: 8, repair: 30 }, { between: 50, repair: 5 }]
    useCell.setState({ line: { ...cell.line!, faults: { seed: 1, shift: 9, robot, belt } } })
    useCompare.setState({ faults: { belt, seed: 1, shift: 2, robot } as Faults })
    expect(renderToStaticMarkup(createElement(Compare))).not.toContain('Keep them in the cell')
  })
  it('is not there for two arms', () => {
    useCompare.setState({ cell, job: 'line', pair: ['ur10e', 'crx5ia'], sides: {}, every: null, faults: undefined, time: 0 })
    expect(textOf(renderToStaticMarkup(createElement(Compare)))).not.toContain('Cost and payback')
  })
  it('of a side that cannot do the job is left out, and the other one still counts', () => {
    const text = show(full, daily, [sides[0], { ...sides[1], why: 'It cannot.', kit: null }])
    expect(text).toContain('Cannot do this')
    expect(text).toContain('For 1,500 boxes per shift, one box costs €0.0207 with 1 UR10e and €0.1200 by hand.')
    expect(text).not.toContain('Neither the price nor the running cost')
  })
})

describe('the chart', () => {
  const ways = waysOf(full, [{ who: 'ur10e', boxes: 1570, each: null }, { who: 'apollo', boxes: 489, each: null }], 8)
  it('shows the steps of both robots, wherever the boxes that are needed are', () => {
    for (const need of [5, 450, 1500, 9000]) {
      const scale = scaleOf(ways, need)
      expect(scale.right).toBeGreaterThanOrEqual(need)
      const steps = ways.flatMap((w) => stepsOf(w, scale))
      expect(new Set(ways.map((w) => stepsOf(w, scale).length > 0))).toEqual(new Set([true, false]))
      for (const s of steps) expect(s.cost).toBeLessThanOrEqual(scale.top)
      expect(stepsOf(ways[1], scale).find((s) => s.robots === 4)!.need).toBe(3 * 489)
    }
  })
  it('draws what the sums say, and a straight jump where one more robot is needed', () => {
    const scale = scaleOf(ways, 1500)
    const line = lineOf(ways[1], scale)
    for (const [n, v] of line) if (n % 489 > 0.01 && n % 489 < 488.9) expect(v).toBeCloseTo(ways[1].at(n), 9)
    const at = line.filter(([n]) => Math.abs(n - 489) < 1e-6).map(([, v]) => v)
    expect(at).toHaveLength(2)
    expect(at[1] / at[0]).toBeCloseTo(2, 3)
    expect(line.at(-1)![0]).toBeCloseTo(scale.right, 9)
  })
})

describe('files and links', () => {
  const own = { ...cell, cost: few }
  const read = (change: (cost: any) => void, from: Cost = few) => {
    const data = JSON.parse(writeCell({ ...cell, cost: from }))
    change(data.cost)
    const r = readCell(JSON.stringify(data))
    if (!r.ok) throw new Error(r.message)
    return r.cell.cost
  }
  it('keep every number, the currency and the marks of the example numbers', async () => {
    expect(read(() => {})).toEqual(few)
    const link = (await linkFor(own, 'https://example.com/'))!
    const back = await readLink(new URL(link).hash)
    expect(back.ok && back.cell.cost).toEqual(few)
    expect(back.ok && back.cell.cost!.example).toContain('apollo.price')
    expect(few.example).not.toContain('need')
    console.log(`link of the ninth example: ${(await linkFor(cell, 'https://example.com/'))!.length} letters, with the cost ${link.length}`)
  })
  it('leave out a number that cannot be one, so that the app asks for it, and never make a zero of it', () => {
    for (const bad of [-1, 1e12, '45000', null, [], {}, true]) expect(read((c) => (c.robots.apollo.price = bad))!.robots.apollo, String(bad)).not.toHaveProperty('price')
    for (const bad of [0, 2.5, 25, '2']) expect(read((c) => (c.common.shifts = bad))!.common, String(bad)).not.toHaveProperty('shifts')
    expect(read((c) => (c.common.pace = 0))!.common).not.toHaveProperty('pace')
    expect(read((c) => (c.robots.ur10e.years = 0))!.robots.ur10e).not.toHaveProperty('years')
    expect(read((c) => (c.robots.apollo.tool = 0))!.robots.apollo!.tool).toBe(0)
  })
  it('take no robot, field or mark that there is not', () => {
    const odd = read((c) => {
      c.robots.toaster = { price: 5 }
      c.robots.constructor = { price: 5 }
      c.robots.ur10e.battery = 9
      c.robots.ur10e.note = '<b>'
      c.common.tax = 3
      c.more = 1
      c.example = ['apollo.price', 'apollo.price', 'apollo.nothing', 'toaster.price', 'tax', 'ur10e.battery', 'constructor', '__proto__', 'apollo.price.more', 7, null]
    })!
    expect(odd).toEqual({ ...few, example: ['apollo.price'] })
    expect(Object.keys(odd).sort()).toEqual(['common', 'currency', 'example', 'robots'])
  })
  it('without a currency that the app knows mean nothing', () => {
    for (const bad of ['GBP', '', null, 5, undefined, ['EUR']]) expect(read((c) => (c.currency = bad)), String(bad)).toBeUndefined()
    for (const odd of ['yes', 5, null, []]) {
      const r = readCell(JSON.stringify({ ...JSON.parse(writeCell(cell)), cost: odd }))
      expect(r.ok && 'cost' in r.cell, String(odd)).toBe(false)
    }
  })
  it('of older versions have no word about cost', () => {
    for (const { cell: old } of examples) {
      expect(writeCell(old)).not.toContain('"cost"')
      const r = readCell(writeCell(old))
      expect(r.ok && 'cost' in r.cell).toBe(false)
    }
  })
})

describe('undo', () => {
  it('takes back one number at a time, and all example numbers at once', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    useStudio.setState({ loading: null as never })
    const s = () => useCell.getState()
    s().open(structuredClone(cell))
    startHistory()
    s().setCost(withField(noCost, 'apollo', 'price', 70000))
    s().setCost(withExamples(s().cost!, ['ur10e', 'apollo']))
    expect(currentCell().cost!.example).toHaveLength(18)
    s().undo()
    expect(s().cost).toEqual({ currency: 'EUR', common: {}, robots: { apollo: { price: 70000 } } })
    s().undo()
    expect([s().cost, 'cost' in currentCell()]).toEqual([undefined, false])
    s().redo()
    s().redo()
    expect(s().cost!.robots.ur10e!.price).toBe(45000)
    // Everything empty again is the same as never touched.
    s().setCost(noCost)
    expect('cost' in currentCell()).toBe(false)
  })
})

describe('the cost in the report', () => {
  // Another place of the pallet, so nothing of it comes with the app.
  const own = { ...cell, cost: full, items: cell.items.map((i) => (i.kind === 'pallet' ? { ...i, x: i.x + 0.05 } : i)) }
  it('needs both robots: null without a cost, unknown before they were compared', async () => {
    expect(await costFor({ ...own, cost: undefined })).toBeNull()
    expect(await costFor(own)).toBe('unknown')
  })
  it('takes what was compared in this visit, with the numbers that the line has now', async () => {
    for (const s of sides) keepSide(own, s.robot, s)
    const line = { ...own.line!, faults: daily, scrap: 0.1 }
    const got = await costFor({ ...own, line })
    if (!got || got === 'unknown') throw new Error('no cost')
    expect(got.pair).toEqual(['ur10e', 'apollo'])
    // Nine of ten boxes are good.
    expect(got.plants.map((p) => Math.round(p!.boxes))).toEqual([Math.round(1569.6 * 0.9), Math.round(488.9 * 0.9)])
    expect(got.plants[0]!.each).toHaveLength(200)
    const back = await storedSide({ ...own, line: { ...own.line!, belt: { ...own.line!.belt, interval: 33 } } }, 'apollo')
    expect([back!.kit!.layout.line.belt.interval, back!.cell.line!.belt.interval]).toEqual([33, 33])
    // Another place of anything is another cell.
    expect(storedSide({ ...own, items: own.items.map((i) => (i.kind === 'conveyor' ? { ...i, y: i.y + 0.1 } : i)) }, 'apollo')).toBeNull()
  })
})
