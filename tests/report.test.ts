/** The one-page report: a valid file, one page, and nothing outside it. */
import { describe, expect, it } from 'vitest'
import { examples } from '../src/cell/examples.ts'
import { resultOf } from '../src/cell/runLine.ts'
import type { Result } from '../src/cell/runLine.ts'
import { lineInputOf, planInputOf } from '../src/cell/stored.ts'
import { reportPage } from '../src/report/page.ts'
import { PAGE, textWidth } from '../src/report/pdf.ts'
import { storedPlan } from '../src/state/stored.ts'
import { planLine } from '../src/cell/acts.ts'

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
