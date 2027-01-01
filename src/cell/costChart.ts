/** The chart of the cost per box against the boxes that are needed: for the screen and for the PDF. */
import { cheaper, costOf, problemOf } from './cost.ts'
import type { Plant } from './cost.ts'
import { rangesText } from './costWords.ts'
import type { Cost } from './costFields.ts'
import { isWalker } from './sides.ts'
import type { Doer } from './sides.ts'

/** One way to do the work, and how many boxes one robot makes, or null by hand. */
export interface Way {
  who: Doer | null
  at: (need: number) => number
  boxes: number | null
}
export function waysOf(cost: Cost, plants: readonly (Plant | null)[], hours: number): Way[] {
  if (cost.common.need === undefined || problemOf(cost, hours)) return []
  const hand = costOf(cost, null, hours)
  const robots = plants.flatMap((p): Way[] => {
    const at = p && p.boxes > 0 ? costOf(cost, p, hours) : null
    return at ? [{ who: p!.who, at, boxes: p!.boxes }] : []
  })
  return [...robots, ...(hand ? [{ who: null, at: hand, boxes: null }] : [])]
}

const nice = (v: number) => [1, 2, 2.5, 5, 10].map((n) => n * 10 ** Math.floor(Math.log10(v))).find((n) => n >= v * (1 - 1e-9))!
/** Just after the n-th robot is full, the next one is there. */
const after = (boxes: number, n: number) => boxes * n * (1 + 1e-6) + 1e-6
export interface Scale {
  right: number
  step: number
  top: number
  up: number
  /** Digits behind the point at the lines. */
  digits: number
}
/** Wide enough for the boxes that are needed and for a step of every robot, and high enough to see those steps. */
export function scaleOf(ways: readonly Way[], need: number): Scale {
  const most = Math.max(need * 1.4, ...ways.map((w) => (w.boxes ?? 0) * 1.3), 5)
  const step = nice(most / 5)
  const right = Math.ceil(most / step - 1e-9) * step
  const steps = Math.max(...ways.map((w) => w.at(w.boxes === null ? 1 : after(w.boxes, 1)))) * 1.1
  // Very few boxes cost a lot each. That end of the line leaves the picture at the top.
  const high = Math.max(steps, Math.min(steps * 2, ...ways.map((w) => w.at(need) * 1.1))) || 1
  const up = nice(high / 4)
  const power = Math.floor(Math.log10(up) + 1e-9)
  return { right, step, top: Math.ceil(high / up - 1e-9) * up, up, digits: Math.max(0, -power + (Math.abs(up / 10 ** power - 2.5) < 1e-6 ? 1 : 0)) }
}
/** The line of one way, as boxes and cost. It jumps where one more robot is needed. */
export function lineOf({ at, boxes }: Way, { right, top }: Scale): [number, number][] {
  if (boxes === null) return [[0, at(1)], [right, at(1)]]
  const out: [number, number][] = []
  for (let k = 1; (k - 1) * boxes < right; k++) {
    // The first stretch begins where it comes into the picture from above.
    const [from, to] = [Math.max((k - 1) * boxes, (at(1) / top) * 0.9, 0.5), Math.min(k * boxes, right)]
    for (let i = 0; i <= 40 && from < to; i++) {
      const n = from * (to / from) ** (i / 40)
      out.push([n, at(Math.min(Math.max(n, after(boxes, k - 1)), to))])
    }
  }
  return out
}
/** Where one more robot is needed: so many boxes, the cost right after it, and the robots from there on. */
export const stepsOf = ({ at, boxes }: Way, { right }: Scale): { need: number; cost: number; robots: number }[] =>
  boxes === null || right / boxes > 40 ? [] : Array.from({ length: Math.ceil(right / boxes) - 1 }, (_, i) => ({ need: (i + 1) * boxes, cost: at(after(boxes, i + 1)), robots: i + 2 }))

/** From how many boxes each way is cheaper: every robot against work by hand, and the humanoid against the arm. */
export function cheaperTexts(ways: readonly Way[], { right }: Scale, name: (who: Doer) => string): string[] {
  const word = (w: Way) => (w.who ? name(w.who) : 'work by hand')
  const hand = ways.find((w) => !w.who)
  const robots = ways.filter((w) => w.who)
  const pairs: (readonly [Way, Way])[] = hand ? robots.map((r) => [r, hand] as const) : []
  if (robots.length === 2) pairs.push([...robots].sort((a, b) => Number(isWalker(b.who!)) - Number(isWalker(a.who!))) as [Way, Way])
  return pairs.map(([a, b]) => rangesText(word(a), word(b), cheaper(a.at, b.at, right), right))
}
