/** The report: a valid file, one page, another one about the cost, and nothing outside them. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { examples } from '../src/cell/examples.ts'
import { resultOf } from '../src/cell/runLine.ts'
import type { Result } from '../src/cell/runLine.ts'
import { lineInputOf, planInputOf } from '../src/cell/stored.ts'
import { reportPage } from '../src/report/page.ts'
import { PAGE, textWidth } from '../src/report/pdf.ts'
import { storedPlan } from '../src/state/stored.ts'
import { planLine } from '../src/cell/acts.ts'
import { plantOf } from '../src/cell/cost.ts'
import { noCost, withExamples, withField } from '../src/cell/costFields.ts'
import type { Cost } from '../src/cell/costFields.ts'
import type { Faults } from '../src/cell/faults.ts'
import { leanOf, manyShifts } from '../src/cell/many.ts'
import { sideInput } from '../src/cell/sides.ts'
import { keyOf, relined } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'
import type { CostInput } from '../src/report/costPage.ts'

const photo = { jpeg: new Uint8Array([255, 216, 255, 217]), w: 1600, h: 700 }
const make = async ({ cell }: (typeof examples)[number], result: Result | null = null) => {
  const task = planInputOf(cell)
  return reportPage({ cell, picture: photo, date: '1 January 2026', line: result, plan: (task && (await storedPlan(task))) || null, drawText: () => photo })
}
const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1')
const pieces = (file: string) =>
  [...file.matchAll(/BT \/F(\d) ([\d.]+) Tf (\S+) (\S+) \S+ \S+ (\S+) (\S+) Tm <([0-9a-f]*)> Tj ET/g)].map(([, font, size, c, s, x, y, hex]) => {
    const words = Buffer.from(hex, 'hex').toString('latin1')
    const width = textWidth(words, Number(size), font === '2')
    return { words, x: Number(x), y: Number(y), right: Number(x) + Number(c) * width, top: Number(y) + Number(s) * width }
  })

describe('report', () => {
  it.each(examples.map((e) => [e.id, e] as const))('%s: one page, a valid file, all text on the page', async (_, example) => {
    const file = text((await make(example)).bytes('Test'))
    expect(file.startsWith('%PDF-1.')).toBe(true)
    expect(file.trimEnd().endsWith('%%EOF')).toBe(true)
    expect(file.match(/\/Type \/Page\b/g)).toHaveLength(1)
    // Every entry of the table points at the object it names.
    const start = Number(file.match(/startxref\s+(\d+)/)![1])
    expect(file.slice(start, start + 4)).toBe('xref')
    const entries = [...file.slice(start).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
    expect(entries.length).toBeGreaterThan(4)
    entries.forEach((at, i) => expect(file.slice(at, at + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)))
    const all = pieces(file)
    expect(all.length).toBeGreaterThan(20)
    for (const t of all) {
      expect(Math.min(t.x, t.right), t.words).toBeGreaterThanOrEqual(20)
      expect(Math.max(t.x, t.right), t.words).toBeLessThanOrEqual(PAGE.w - 20)
      expect(Math.min(t.y, t.top), t.words).toBeGreaterThan(20)
      expect(Math.max(t.y, t.top), t.words).toBeLessThan(PAGE.h - 20)
    }
    expect(all.map((t) => t.words).join(' ')).toContain('not a safety assessment')
  })

  it('shows the results of the shift', async () => {
    const example = examples.find((e) => e.id === 'tending')!
    const planned = planLine(lineInputOf(example.cell)!)
    if (!planned.ok) throw new Error(planned.why)
    const file = pieces(text((await make(example, resultOf(planned.kit).result)).bytes('Test'))).map((t) => t.words).join(' ')
    for (const words of ['Parts per hour', '49.8', '398', 'bottleneck']) expect(file).toContain(words)
  })

  it('manages a full cell and a name in other letters', async () => {
    const example = examples.find((e) => e.id === 'full-line')!
    const box = examples.flatMap((e) => e.cell.items).find((i) => i.kind === 'box')!
    const items = Array.from({ length: 200 }, (_, i) => ({ ...box, id: `box-${i + 1}`, x: (i % 20) / 2, y: Math.floor(i / 20) }))
    const file = text((await make({ ...example, cell: { ...example.cell, name: 'Κελί 1', items } })).bytes('Κελί'))
    for (const t of pieces(file)) expect(Math.min(t.y, t.top), t.words).toBeGreaterThan(20)
    expect(file.match(/\/Type \/Page\b/g)).toHaveLength(1)
    expect(file).toMatch(/\/Title/)
  })
})

describe('the page about the cost', () => {
  const example = examples.find((e) => e.id === 'humanoid-or-arm')!
  const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
  const faults: Faults = { seed: 1, shift: 1, robot: { between: 8, repair: 30 } }
  const sides = (['ur10e', 'apollo'] as const).map((who) => stored.sides!.find((s) => s.key === keyOf(sideInput(example.cell, who, true)!))!.side)
  const input = (cost: Cost, broken: Faults | undefined): CostInput => ({
    cost, pair: ['ur10e', 'apollo'], hours: 8, faults: broken, boxes: true,
    plants: sides.map((s) => {
      const many = manyShifts(leanOf(relined(s.kit!, { ...s.kit!.layout.line, ...(broken && { faults: broken }) })), broken ? 200 : 1)
      return plantOf(s.robot, many.boxes, broken ? many : null)
    }),
  })
  const full = withExamples(noCost, ['ur10e', 'apollo'])
  const page = (cost: CostInput | 'unknown' | null, more = {}) => reportPage({ cell: { ...example.cell, name: 'Cost' }, picture: photo, date: '1 January 2027', line: null, plan: null, drawText: () => photo, cost, ...more }).bytes('Test')
  const words = (bytes: Uint8Array) => pieces(text(bytes)).map((t) => t.words).join(' ')

  it('is a second page, in a valid file, with all text inside', () => {
    for (const cost of [full, withField(full, null, 'need', 450), withField(full, 'apollo', 'price', undefined), withField({ ...full, currency: 'SEK' }, 'apollo', 'price', 123_456_789), withField(full, null, 'need', 100_000)]) {
      const file = text(page(input(cost, faults)))
      expect(file.match(/\/Type \/Page\b/g)).toHaveLength(2)
      const start = Number(file.match(/startxref\s+(\d+)/)![1])
      const entries = [...file.slice(start).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
      entries.forEach((at, i) => expect(file.slice(at, at + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)))
      const kids = [...file.match(/\/Kids \[([^\]]*)\]/)![1].matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]))
      for (const k of kids) expect(file.slice(entries[k - 1], entries[k - 1] + 40)).toContain('/Type /Page')
      for (const t of pieces(file)) {
        expect(Math.min(t.x, t.right), t.words).toBeGreaterThanOrEqual(20)
        expect(Math.max(t.x, t.right), t.words).toBeLessThanOrEqual(PAGE.w - 20)
        expect(Math.min(t.y, t.top), t.words).toBeGreaterThan(20)
      }
      // Nothing of it runs into the foot of the page, but the foot itself.
      const second = pieces(file.slice(entries[kids[1] - 1]))
      for (const t of second) if (!/^A first calculation, and not an offer\.$|^Not affiliated/.test(t.words)) expect(t.y, t.words).toBeGreaterThan(PAGE.h - 804)
    }
  })
  it('says the same as the screen, and marks every result as an example', () => {
    const all = words(page(input(full, faults)))
    for (const t of ['For 1,500 boxes per shift, one box costs', '4 Apollo robots', '165 of 200', '1.02 years', 'Not in its life', 'even if the robot itself were free', '45,000 *', '* Example, not real prices', 'not an offer']) expect(all).toContain(t)
    // At the head, what was typed in, the results, the break-even price, the chart, and below the numbers.
    expect(all.split('Example, not real prices')).toHaveLength(7)
    const { example: _, ...own } = full
    expect(words(page(input(own, faults)))).not.toContain('Example')
  })
  it('is not there without a cost, and the first page says why when the robots were not compared', () => {
    expect(text(page(null)).match(/\/Type \/Page\b/g)).toHaveLength(1)
    const line = resultOf(sides[0].kit as never).result
    const file = page('unknown', { line })
    expect(text(file).match(/\/Type \/Page\b/g)).toHaveLength(1)
    expect(words(file)).toContain('the cost is not in this report')
  })
  it('the first page has the average of many shifts when something can break down', () => {
    const kit = relined(sides[0].kit!, { ...sides[0].kit!.layout.line, faults })
    const all = words(page(null, { line: resultOf(kit as never).result, many: manyShifts(leanOf(kit)) }))
    for (const t of ['1570', '1436 to 1629 parts', '55.5%', 'averages of 200 shifts', 'the robot after 8 h of work, for 30 min']) expect(all).toContain(t)
    expect(all).not.toContain('This is shift')
  })
})
