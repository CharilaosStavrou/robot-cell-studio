/** Runs many shifts of a line, so that the page stays quick meanwhile. */
import { manyShifts } from './many.ts'
import type { Lean, Many } from './many.ts'

export interface ShiftsJob {
  id: number
  lean: Lean
}
export interface ShiftsAnswer {
  id: number
  many: Many
}
self.onmessage = ({ data: { id, lean } }: MessageEvent<ShiftsJob>) => self.postMessage({ id, many: manyShifts(lean) } satisfies ShiftsAnswer)
