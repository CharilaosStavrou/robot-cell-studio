/** What the 2D plan shows: which point is in the middle, and how many pixels a metre takes. */
import { create } from 'zustand'
import type { Place } from '../cell/check.ts'
import type { Item } from '../cell/items.ts'
import { rectOf } from '../cell/place.ts'
import { printsOf } from '../cell/walker.ts'
import { useCell } from '../state/cell.ts'
import { usePlay } from '../state/play.ts'

interface PlanView {
  x: number
  y: number
  scale: number
  /** True once the camera has arrived above the cell and the drawing takes over. */
  shown: boolean
}
export const usePlan = create<PlanView>(() => ({ x: 0, y: 0, scale: 200, shown: false }))
export const MIN_SCALE = 25
export const MAX_SCALE = 1200

/** The side panels cover part of the picture; this shifts its middle to what is left. */
export function pictureShift(width: number, height: number): [number, number] {
  return window.innerWidth > 860 ? [Math.min(150, width * 0.1), 0] : [0, -height * 0.05]
}

/** Smallest box around everything in the cell, and around the path of the mobile robot. */
export function bounds(items: readonly Item[], place: Place, around = 0.35, way: readonly { x: number; y: number }[] = []) {
  const rects = [{ x: place.x, y: place.y, half: [around, around] }, ...items.map(rectOf), ...way.map((p) => ({ ...p, half: [0.4, 0.4] }))]
  const low = (k: 0 | 1) => Math.min(...rects.map((r) => (k ? r.y : r.x) - r.half[k]))
  const high = (k: 0 | 1) => Math.max(...rects.map((r) => (k ? r.y : r.x) + r.half[k]))
  return { x0: low(0), x1: high(0), y0: low(1), y1: high(1) }
}

/** Height of the timeline of a production run, which has a row for everyone in the line. 0 while it is closed. */
export function lineFoot(): number {
  const { line, teachOpen, teachTab, items } = useCell.getState()
  if (!line || !teachOpen || teachTab !== 'line') return 0
  const mobile = [line.from, line.to].some((id) => items.some((i) => i.id === id && i.kind === 'mir'))
  const rows = 1 + (line.machine ? 1 : 0) + (mobile ? 1 : 0)
  return window.innerWidth > 860 ? 141 + 26 * rows + 20 : 130 + 22 * rows + 8
}

/** Fits the cell and the reach circle into the free part of the picture. */
export function fitPlan(width: number, height: number, items: readonly Item[], place: Place, reach: number, way: readonly { x: number; y: number }[]) {
  // Where a humanoid walks belongs to the picture too, and one more row makes the timeline higher.
  const { plan, outdated } = usePlay.getState()
  const walker = useCell.getState().teachOpen && !outdated ? plan?.walker : undefined
  const b = bounds(items, place, reach, [...way, ...(walker ? printsOf(walker).line.map(([x, y]) => ({ x, y })) : [])])
  // What the panels and the outer dimension lines leave free: left, top, right, bottom.
  const foot = lineFoot() || (walker ? (plan!.mir ? 178 : 143) + (window.innerWidth > 860 ? 40 : 0) : 0)
  const free = window.innerWidth > 860 ? [276, 92, width - 372, height - Math.max(204, foot + 62)] : [66, 100, width - 16, height - Math.max(74, foot + 56)]
  const [w, h] = [Math.max(60, free[2] - free[0]), Math.max(60, free[3] - free[1])]
  const best = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0))
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, best))
  const [dx, dy] = pictureShift(width, height)
  usePlan.setState({
    x: (b.x0 + b.x1) / 2 - (free[0] + w / 2 - (width / 2 - dx)) / scale,
    y: (b.y0 + b.y1) / 2 + (free[1] + h / 2 - (height / 2 - dy)) / scale,
    scale,
  })
}
