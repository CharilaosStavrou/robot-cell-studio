/**
 * What the time for one box is made of, over a whole run. Every second of the run belongs to
 * exactly one use, so the parts add up to the time per box: seconds of the run over boxes put down.
 */
import { keyOf } from './acts.ts'
import type { Act, ActKind, Kit } from './acts.ts'
import { brokenWait } from './production.ts'
import type { Run, Why } from './production.ts'
import { BOTH } from '../humanoid/gait.ts'
import type { HumanoidPlan, Stage } from '../humanoid/plan.ts'

/** On foot without and with a turn, both hands at the box, the arm on its way, its gripper closing or opening, and standing still. The last one is a repair, its own or that of something it waits for. */
export type Use = 'walk' | 'turn' | 'lift' | 'move' | 'grip' | 'wait' | 'change' | 'battery' | 'down'
export const uses: readonly Use[] = ['walk', 'turn', 'lift', 'move', 'grip', 'wait', 'change', 'battery', 'down']
export const useWords: Record<Use, string> = {
  walk: 'Walking', turn: 'Turning', lift: 'Lifting and putting down', move: 'Moving', grip: 'Gripping and letting go', wait: 'Waiting', change: 'Pallet change', battery: 'Battery', down: 'Breakdown',
}
export interface Piece {
  from: number
  to: number
  use: Use
}

/** From the moment it bends down to a box until it has lifted it, and the same for putting it down. */
const AT_BOX: ReadonlySet<Stage> = new Set<Stage>(['reach', 'grip', 'lift', 'lower', 'release', 'rise'])
/** One walk, piece by piece. A step turns when the body looks another way after it than before. */
export function piecesOfWalk(walk: HumanoidPlan): Piece[] {
  const out: Piece[] = walk.stages.filter((s) => AT_BOX.has(s.kind)).map((s) => ({ from: s.start, to: s.start + s.seconds, use: 'lift' }))
  const still = [...out].sort((a, b) => a.from - b.from)
  walk.steps.forEach((s, i) => {
    const before = i ? walk.steps[i - 1].to.a : walk.first[s.foot].a
    if (Math.abs(s.to.a - before) < 1e-6) return
    // A step lasts until the next one may begin.
    let [from, to] = [s.start, s.start + s.seconds / (1 - BOTH)]
    for (const p of still) {
      if (p.from <= from && p.to > from) from = p.to
      if (p.from > from && p.from < to) to = p.from
    }
    if (to > from) out.push({ from, to, use: 'turn' })
  })
  return fill(out, walk.seconds, 'walk')
}
const piecesOfAct = ({ plan, seconds }: Act): Piece[] =>
  fill(plan.steps.filter((s) => s.kind === 'grip' || s.kind === 'release').map((s) => ({ from: s.start, to: s.start + s.seconds, use: 'grip' as const })), seconds, 'move')
/** Everything in between gets one use. No moment is counted twice and none is left out. */
function fill(pieces: Piece[], seconds: number, use: Use): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const p of [...pieces].sort((a, b) => a.from - b.from)) {
    const to = Math.min(p.to, seconds)
    if (p.from > at) out.push({ from: at, to: p.from, use })
    if (to > Math.max(at, p.from)) out.push({ from: Math.max(at, p.from), to, use: p.use })
    at = Math.max(at, to)
  }
  if (seconds > at) out.push({ from: at, to: seconds, use })
  return out
}

const still: Partial<Record<Why, Use>> = { broken: 'down', pallet: 'change', toStation: 'battery', fromStation: 'battery', swap: 'battery', charging: 'battery', spare: 'battery', empty: 'battery' }
export interface Split {
  /** Boxes put down in the run, and the seconds of the run. */
  boxes: number
  seconds: number
  /** Seconds of the whole run for each use. */
  all: Record<Use, number>
}
/** The pieces of each movement or walk, without the movement itself. That is all that many shifts need. */
export type Pieces = { acts: Record<string, Piece[]>; come: Piece[] }
export const piecesOf = ({ walker, acts }: Kit): Pieces => ({
  acts: walker ? Object.fromEntries(Object.entries(walker.acts).map(([key, a]) => [key, piecesOfWalk(a.walk)])) : Object.fromEntries(Object.entries(acts).map(([key, a]) => [key, piecesOfAct(a)])),
  come: walker?.come ? piecesOfWalk(walker.come) : [],
})
const known = new WeakMap<object, Pieces>()
export function splitOf(kit: Pick<Kit, 'layout' | 'moves' | 'acts' | 'walker'>, run: Run, pieces?: Pieces): Split {
  const all = Object.fromEntries(uses.map((u) => [u, 0])) as Record<Use, number>
  const whole = kit.walker?.acts ?? kit.acts
  let of = pieces ?? known.get(whole)
  if (!of) known.set(whole, (of = piecesOf(kit as Kit)))
  /** What falls between two seconds of a walk or a movement. What is cut off at the end of the run does not count. */
  const count = (list: readonly Piece[], from: number, to: number) => {
    for (const p of list) all[p.use] += Math.max(0, Math.min(p.to, to) - Math.max(p.from, from))
  }
  const began = new Map<number, [ActKind, number]>()
  const machine = kit.layout.line.machine !== null
  run.first.forEach((t, n) => began.set(t, [machine ? 'load' : 'move', n]))
  run.second.forEach((t, n) => began.set(t, ['unload', n]))
  // After a repair a movement goes on where it was.
  let [list, done]: [readonly Piece[], number] = [of.come, 0]
  for (const s of run.arm) {
    if (s.why === 'come' || s.why === 'act') {
      const next = s.why === 'act' ? began.get(s.start) : undefined
      if (next) [list, done] = [of.acts[keyOf(kit, ...next)], 0]
      count(list, done, done + s.seconds)
      done += s.seconds
    } else {
      const broken = brokenWait(run, s)
      all.down += broken
      all[still[s.why] ?? 'wait'] += s.seconds - broken
    }
  }
  return { boxes: run.done.filter((t) => t <= run.seconds).length, seconds: run.seconds, all }
}
/** Seconds of one box, or null when none was put down. */
export const perBox = ({ boxes, seconds, all }: Split): { seconds: number; of: Record<Use, number> } | null =>
  boxes ? { seconds: seconds / boxes, of: Object.fromEntries(uses.map((u) => [u, all[u] / boxes])) as Record<Use, number> } : null
/** Share of the time in which the robot moves, walks or has its hands at a box. */
export const workOf = ({ all, seconds }: Split) => (['walk', 'turn', 'lift', 'move', 'grip'] as const).reduce((sum, u) => sum + all[u], 0) / seconds
