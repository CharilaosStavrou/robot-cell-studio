/**
 * The floor that body and box cover during a job, seen from above. The floor is a grid of squares
 * of 50 mm, and a square counts when a part of the robot or the box was above its middle at some
 * moment. An arm and a humanoid are measured by this same function, in the same steps of time.
 */
import type { Solid } from '../collision/arm.ts'

/** Metres of one square, and seconds between two looks. */
export const SQUARE = 0.05
export const EVERY = 0.05

export class Cover {
  private readonly seen = new Set<number>()
  add(solids: readonly Solid[]) {
    for (const s of solids) this.one(s.points)
  }
  /** Square metres. */
  get area() {
    return this.seen.size * SQUARE * SQUARE
  }
  private one(points: Solid['points']) {
    const hull = outline(points)
    let [low, high] = [Infinity, -Infinity]
    for (const [, y] of hull) [low, high] = [Math.min(low, y), Math.max(high, y)]
    for (let j = Math.ceil(low / SQUARE - 0.5 - SPARE); (j + 0.5) * SQUARE <= high + SPARE * SQUARE; j++) {
      const y = (j + 0.5) * SQUARE
      let [left, right] = [Infinity, -Infinity]
      hull.forEach((a, k) => {
        const b = hull[(k + 1) % hull.length]
        if (Math.min(a[1], b[1]) > y || Math.max(a[1], b[1]) < y) return
        const at = a[1] === b[1] ? [a[0], b[0]] : [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])]
        for (const x of at) [left, right] = [Math.min(left, x), Math.max(right, x)]
      })
      for (let i = Math.ceil(left / SQUARE - 0.5 - SPARE); (i + 0.5) * SQUARE <= right + SPARE * SQUARE; i++) this.seen.add((i + 5000) * 10000 + j + 5000)
    }
  }
}
/** A middle right on an edge counts, whatever the last digit says. */
const SPARE = 1e-6

/** The corners of a solid as seen from above, in order. */
function outline(points: Solid['points']): [number, number][] {
  const p = points.map(([x, y]): [number, number] => [x, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const c of list) {
      while (out.length > 1 && (out.at(-1)![0] - out.at(-2)![0]) * (c[1] - out.at(-2)![1]) - (out.at(-1)![1] - out.at(-2)![1]) * (c[0] - out.at(-2)![0]) <= 0) out.pop()
      out.push(c)
    }
    return out.slice(0, -1)
  }
  return [...half(p), ...half([...p].reverse())]
}
