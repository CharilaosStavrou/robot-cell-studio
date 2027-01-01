/** The second page of the report: what was typed in, what it comes to, and the chart. Only when somebody filled in the cost. */
import { byHand, missingFor, problemOf, sideCost } from '../cell/cost.ts'
import type { Plant } from '../cell/cost.ts'
import { cheaperTexts, lineOf, scaleOf, stepsOf, waysOf } from '../cell/costChart.ts'
import { ownOf, usesExample } from '../cell/costFields.ts'
import type { Common, Cost, Own } from '../cell/costFields.ts'
import { EXAMPLE, costMethod, costRows, costSentence, evenTexts, labels, missingText, signed } from '../cell/costWords.ts'
import type { Faults } from '../cell/faults.ts'
import { isWalker } from '../cell/sides.ts'
import type { Doer } from '../cell/sides.ts'
import { the, naming } from '../cell/verdict.ts'
import { nameOf } from '../cell/names.ts'
import { GREY, HAIR, INK, LEFT, RIGHT, faultsText, foot } from './parts.ts'
import { textWidth, wrap } from './pdf.ts'
import type { Color, Pdf } from './pdf.ts'

export interface CostInput {
  cost: Cost
  pair: readonly Doer[]
  /** Null for a robot that cannot do the job. */
  plants: readonly (Plant | null)[]
  hours: number
  faults: Faults | undefined
  /** Boxes, or parts of metal. */
  boxes: boolean
}
const AMBER: Color = [255, 244, 222]
const EDGE: Color = [226, 190, 120]
const SIDES: readonly Color[] = [INK, [70, 104, 150]]
const HAND: Color = [120, 128, 136]

export function costPage(pdf: Pdf, { cost, pair, plants, hours, faults, boxes }: CostInput, date: string) {
  const say = naming(boxes)
  const wide = RIGHT - LEFT
  const sides = plants.map((p) => p && sideCost(cost, p, hours))
  const hand = byHand(cost)
  const example = usesExample(cost, pair)
  pdf.page()
  let y = 54
  /** The mark stands next to everything that an example number has a part in. */
  const title = (text: string, size = 11) => {
    pdf.text(LEFT, y, text, { size, bold: true })
    if (!example) return
    const [x, w] = [LEFT + textWidth(text, size, true) + 8, textWidth(EXAMPLE, 8, true) + 10]
    pdf.rect(x, y - 9, w, 12, { fill: AMBER, line: EDGE, width: 0.6 })
    pdf.text(x + 5, y - 0.3, EXAMPLE, { size: 8, bold: true })
  }
  const lines = (text: string, { size = 9, color = INK, width = wide, bold = false, x = LEFT } = {}) => {
    for (const l of wrap(say(text), size, width, bold)) {
      pdf.text(x, y, l, { size, color, bold })
      y += size * 1.28
    }
  }
  title('Cost and payback', 18)
  pdf.text(RIGHT, 46, 'Robot Cell Studio', { size: 9, bold: true, align: 'right' })
  pdf.text(RIGHT, 58, date, { size: 9, color: GREY, align: 'right' })
  y += 22
  const able = pair.filter((_, i) => plants[i])
  const missing = [...missingFor(cost, null), ...able.flatMap((r) => missingFor(cost, r))]
  const sentence = costSentence(cost, sides.filter((s) => s !== null), hand)
  lines([sentence, problemOf(cost, hours), missing.length ? missingText(missing) : null].filter(Boolean).join(' '), { size: 10.5, bold: true })
  y += 1
  lines(faults ? `Averages of shifts of ${Number(hours.toFixed(1))} h with breakdowns. ${faultsText(faults)} That is an assumption.` : `Shifts of ${Number(hours.toFixed(1))} h without breakdowns.`, { color: GREY, size: 8.5 })

  lines('As in "Humanoid or arm?", both robots put the boxes on places with room for hands between them. So the arm can make another number of boxes here than on the first page.', { color: GREY, size: 8.5 })

  // What was typed in: for all on the left, then each robot.
  y += 14
  title('What was typed in')
  y += 15
  const third = (wide - 36) / 3
  const block = (n: number, name: string, who: Doer | null, fields: readonly (Common | Own)[]) => {
    const x = LEFT + n * (third + 18)
    pdf.text(x, y, name, { size: 9, bold: true })
    fields.forEach((f, i) => {
      const value = who ? cost.robots[who]?.[f as Own] : cost.common[f as Common]
      const mark = cost.example?.includes(who ? `${who}.${f}` : f) ? ' *' : ''
      const at = y + 14 + i * 13
      pdf.text(x, at, say(labels[f]), { size: 8.5, color: GREY })
      pdf.text(x + third, at, value === undefined ? 'empty' : `${value.toLocaleString('en-US', { maximumFractionDigits: 4 })}${mark}`, { size: 8.5, bold: true, align: 'right' })
      pdf.shape([[x, at + 3.6], [x + third, at + 3.6]], { line: HAIR, width: 0.4, open: true })
    })
    return fields.length
  }
  const most = Math.max(block(0, `For all, in ${{ EUR: 'euro', SEK: 'krona', USD: 'dollar' }[cost.currency]}`, null, ['need', 'shifts', 'days', 'kwh', 'pace', 'rate']), ...pair.map((r, i) => block(i + 1, `${nameOf(r)}, for one`, r, ownOf(r))))
  y += 14 + most * 13 + 4
  if (example) lines(`* ${EXAMPLE}`, { size: 8 })

  // Results
  y += 12
  title('What it comes to')
  const columns = [LEFT, LEFT + 118, LEFT + 268, LEFT + 418]
  y += 15
  ;[...pair.map(nameOf), 'By hand'].forEach((t, i) => pdf.text(columns[i + 1], y, t, { size: 9, bold: true }))
  y += 5
  costRows(cost, sides, plants, hand).forEach(([label, entries], n) => {
    pdf.shape([[LEFT, y], [RIGHT, y]], { line: HAIR, width: 0.5, open: true })
    const notes = entries.map(([, small], i) => (small ? wrap(say(small), 7.5, (i === 2 ? RIGHT : columns[i + 2] - 10) - columns[i + 1]) : []))
    const names = wrap(say(label), 8.5, 106)
    names.forEach((l, i) => pdf.text(LEFT, y + 11 + i * 10, l, { size: 8.5, color: GREY }))
    entries.forEach(([strong], i) => pdf.text(columns[i + 1], y + 11.5, !n && i < pair.length && !plants[i] ? 'Cannot do this' : strong, { size: 9.5, bold: true }))
    notes.forEach((list, i) => list.forEach((l, k) => pdf.text(columns[i + 1], y + 20.5 + k * 8.6, l, { size: 7.5, color: GREY })))
    y += Math.max(16, 15 + Math.max(...notes.map((l) => l.length)) * 8.6 + (notes.some((l) => l.length) ? 2 : 0), 6 + names.length * 10)
  })

  // Break-even price
  const arm = sides.find((s) => s && !isWalker(s.who)) ?? undefined
  for (const p of plants) {
    const texts = p && isWalker(p.who) ? evenTexts(cost, p, hours, arm, hand) : []
    if (!texts.length) continue
    y += 16
    title(`Break-even price of ${nameOf(p!.who)}`)
    y += 13
    lines(texts.join(' '))
  }

  // Chart
  const ways = waysOf(cost, plants, hours)
  if (ways.length) {
    y += 14
    title(say('Cost per box, by the boxes needed per shift'))
    const scale = scaleOf(ways, cost.common.need!)
    const [x0, x1, y0, y1] = [LEFT + 46, RIGHT - 58, y + 9, y + 104]
    const x = (n: number) => x0 + (n / scale.right) * (x1 - x0)
    const up = (v: number) => y0 + (1 - Math.min(v, scale.top) / scale.top) * (y1 - y0)
    for (let k = 0; k * scale.up <= scale.top * 1.0001; k++) {
      pdf.shape([[x0, up(k * scale.up)], [x1, up(k * scale.up)]], { line: HAIR, width: 0.4, open: true })
      pdf.text(x0 - 5, up(k * scale.up) + 2.6, signed((k * scale.up).toFixed(scale.digits), cost.currency), { size: 7.5, color: GREY, align: 'right' })
    }
    for (let k = 0; k * scale.step <= scale.right * 1.0001; k++) pdf.text(x(k * scale.step), y1 + 11, (k * scale.step).toLocaleString('en-US'), { size: 7.5, color: GREY, align: 'middle' })
    const colorOf = (who: Doer | null) => (who ? SIDES[Math.max(0, pair.indexOf(who))] : HAND)
    pdf.shape([[x(cost.common.need!), y0], [x(cost.common.need!), y1]], { line: GREY, width: 0.6, open: true, dash: '1.5 2' })
    const ends = ways.map((w) => ({ w, at: up(w.at(scale.right)) })).sort((a, b) => a.at - b.at)
    for (let i = 1; i < ends.length; i++) ends[i].at = Math.max(ends[i].at, ends[i - 1].at + 10)
    for (let i = ends.length - 1, low = y1; i >= 0; i--, low -= 10) ends[i].at = Math.min(ends[i].at, low)
    for (const w of ways) {
      // What is above the picture is left out, and not drawn along its edge.
      const inside = lineOf(w, scale).filter(([, v]) => v <= scale.top)
      pdf.shape(inside.map(([n, v]) => [x(n), up(v)] as const), { line: colorOf(w.who), width: 1.2, open: true, dash: w.who ? '' : '4 3' })
      if (w.boxes === null || x(w.boxes) - x(0) >= 16) for (const s of stepsOf(w, scale)) {
        // On the other side of the step where the dotted line would cross it.
        const near = Math.abs(x(cost.common.need!) - x(s.need) - 6) < 7
        pdf.text(x(s.need) + (near ? -2 : 2), up(s.cost) - 2.5, `${s.robots}×`, { size: 6.5, color: GREY, align: near ? 'right' : 'left' })
      }
    }
    for (const { w, at } of ends) pdf.text(x1 + 6, at + 2.8, w.who ? nameOf(w.who) : 'By hand', { size: 8, bold: true })
    y = y1 + 22
    lines(`Dotted: the ${cost.common.need!.toLocaleString('en-US')} boxes that are needed. 2× means that two robots are needed from there on.`, { size: 7.5, color: GREY })
    lines(cheaperTexts(ways, scale, (who) => the({ who, name: nameOf(who) })).join(' '), { size: 8.5 })
  }
  y += 5
  for (const t of costMethod(faults !== undefined)) lines(t, { size: 7.5, color: GREY })
  foot(pdf, 'A first calculation, and not an offer.')
}
