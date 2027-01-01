/** What both pages of the report have in common. */
import { units } from '../cell/faults.ts'
import type { Faults } from '../cell/faults.ts'
import { PAGE } from './pdf.ts'
import type { Color, Pdf } from './pdf.ts'

export const INK: Color = [21, 24, 28]
export const GREY: Color = [90, 98, 106]
export const HAIR: Color = [200, 205, 210]
export const LEFT = 40
export const RIGHT = PAGE.w - 40

export function foot(pdf: Pdf, text: string) {
  pdf.shape([[LEFT, 806], [RIGHT, 806]], { line: HAIR, width: 0.5, open: true })
  pdf.text(LEFT, 818, text, { size: 8, bold: true })
  pdf.text(RIGHT, 818, 'Not affiliated with the robot manufacturers.', { size: 8, color: GREY, align: 'right' })
}
/** What breaks down how often, in one sentence for all units. */
export function faultsText(faults: Faults): string {
  const names = { robot: 'the robot', machine: 'the CNC machine', belt: 'a conveyor', mobile: 'the MiR250' }
  const all = units.flatMap((u) => (faults[u] ? [`${names[u]} after ${Number(faults[u].between.toFixed(1))} h of work, for ${Number(faults[u].repair.toFixed(1))} min`] : []))
  return `On average something breaks down: ${all.join('; ')}.`
}
