/** The two robots next to each other: what was worked out for each, and the clock they share. */
import { create } from 'zustand'
import { armsPart, isWalker, partsOf } from '../cell/sides.ts'
import type { CompareJob, Side, SideMessage } from '../cell/compare.ts'
import type { Doer, Job } from '../cell/sides.ts'
import type { Faults } from '../cell/faults.ts'
import type { Cell } from '../cell/file.ts'
import { humanoidOf } from '../cell/items.ts'
import { checkPart } from '../cell/load.ts'
import { hasWork } from '../cell/shift.ts'
import { loadEngine } from '../cell/walker.ts'
import { robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { currentCell, useCell } from './cell.ts'
import { useLine } from './line.ts'
import { usePlay } from './play.ts'
import { keepSide, storedSide } from './stored.ts'

/** What is known about one side: the result, or how far the planning is, or why there is none. */
export type Work = Side | { share: number } | 'failed' | 'stopped'
interface CompareState {
  /** The cell as it is, with everybody in it. */
  cell: Cell | null
  /** Null when there is nothing to compare yet. */
  job: Job | null
  pair: [Doer, Doer]
  /** By the key that `keyFor` gives. */
  sides: Partial<Record<string, Work>>
  /** Seconds from one box to the next on the conveyor, when that is another one than in the cell. */
  every: number | null
  /** What may break down, the same on both sides. It begins with what the cell says. */
  faults: Faults | undefined
  time: number
  playing: boolean
  /** Who an example wants to see next to its own arm. */
  wish: Doer | null
  speed: number
  open: () => void
  choose: (at: 0 | 1, who: Doer) => void
  again: (who: Doer) => void
  stop: (who: Doer) => void
  close: () => void
}
export const mixedOf = (pair: readonly Doer[]) => pair.some(isWalker)
/** Next to a humanoid an arm uses other places for the boxes, so that is another result. */
export const keyFor = (who: Doer, mixed: boolean) => (mixed && !isWalker(who) ? `${who} with room for hands` : who)
export const isSide = (w: Work | undefined): w is Side => typeof w === 'object' && 'robot' in w

let workers = new Map<string, Worker>()
const asked = new Set<string>()
/** Arms still to be tried when the second one was picked by the app and turns out not to manage the task. */
let next: RobotId[] = []
let first: RobotId | null = null
/** Nothing was taken out of the cell, so what the app has already worked out for its arm counts here too. */
let untouched = false

function work(who: Doer) {
  const { cell, job, pair } = useCompare.getState()
  const mixed = mixedOf(pair)
  const key = keyFor(who, mixed)
  if (!cell || !job || asked.has(key)) return
  asked.add(key)
  const here = () => useCompare.getState().cell === cell && asked.has(key)
  const put = (side: Work) => {
    if (!here()) return
    useCompare.setState((s) => ({ sides: { ...s.sides, [key]: side } }))
    if (mixed || !first || useCompare.getState().pair[1] !== who || (isSide(side) && !side.why) || (typeof side === 'object' && !isSide(side))) return
    // Nobody manages it: then the first one says why.
    const other = next.shift() ?? first
    if (other === first) first = null
    useCompare.setState({ pair: [useCompare.getState().pair[0], other] })
    work(other)
  }
  const show = (side: Side) => {
    // What moves a humanoid is loaded when one is seen for the first time.
    if (!side.kit?.walker) return put(side)
    loadEngine().then(() => put(side), () => put('failed'))
  }
  const plan = () => {
    const own = who === cell.robot.model && !mixed && untouched
    const { plan, outdated } = usePlay.getState()
    const line = useLine.getState()
    const known = own ? { plan: (!outdated && !plan?.walker && plan) || undefined, kit: (!line.outdated && line.kit) || undefined } : undefined
    const task: CompareJob = { cell, robot: who, job, mixed, known }
    if (typeof Worker === 'undefined') return void import('../cell/compare.ts').then(({ compareSide }) => put(compareSide(task)))
    const worker = isWalker(who)
      ? new Worker(new URL('../humanoid/compare.worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../cell/compare.worker.ts', import.meta.url), { type: 'module' })
    workers.set(key, worker)
    const done = () => {
      worker.terminate()
      workers.delete(key)
    }
    worker.onmessage = (e: MessageEvent<SideMessage>) => {
      if (e.data.kind === 'progress') return put({ share: e.data.share })
      if (mixed && job === 'line') keepSide(cell, who, e.data.side)
      show(e.data.side)
      done()
    }
    worker.onerror = () => {
      put('failed')
      done()
    }
    worker.postMessage(task)
  }
  const ready = job === 'line' && mixed ? storedSide(cell, who) : null
  if (!ready) return plan()
  void ready.then((side) => here() && (side ? show(side) : plan()))
}

export const useCompare = create<CompareState>((set, get) => ({
  cell: null,
  job: null,
  pair: ['ur10e', 'crx5ia'],
  sides: {},
  every: null,
  faults: undefined,
  time: 0,
  playing: false,
  wish: null,
  speed: 1,
  open() {
    const { wish } = get()
    const cell = currentCell()
    const { teachTab } = useCell.getState()
    // In a taught task only arms are compared. What a humanoid does there counts as done.
    const arms = armsPart(cell)
    const task = hasWork({ items: arms.items, moves: arms.job?.moves ?? [], route: arms.route })
    const job: Job | null = cell.line && (teachTab === 'line' || !task) ? 'line' : task ? 'task' : null
    const own = cell.robot.model
    const me = humanoidOf(cell.items)
    const mir = [cell.line?.from, cell.line?.to].some((id) => cell.items.find((i) => i.id === id)?.kind === 'mir')
    // A humanoid in the cell that can have this line stands on the other side.
    const walker = job === 'line' && me && (cell.line!.by || (cell.line!.machine === null && !mir)) ? me.kind : null
    // The other arm should at least carry the part. The strongest one that is left does that best.
    const [part] = job ? partsOf(arms, job) : []
    const others = robotIds.filter((r) => r !== own)
    const fits = part ? others.filter((r) => checkPart(part, r, cell.robot.gripper, cell.robot.hand).ok) : others
    const pick = walker ?? fits[0] ?? others[0]
    const other = wish && wish !== own ? wish : pick
    asked.clear()
    untouched = arms === cell
    first = wish || isWalker(other) ? null : other
    next = fits.slice(1)
    set({ cell: job === 'task' ? arms : cell, job, pair: [own, other], sides: {}, every: null, faults: job === 'line' ? cell.line?.faults : undefined, time: 0, playing: true, speed: 1 })
    work(own)
    work(other)
  },
  choose(at, who) {
    first = null
    const pair = [...get().pair] as [Doer, Doer]
    if (pair[1 - at] === who) pair.reverse()
    else pair[at] = who
    set({ pair, time: 0, playing: true })
    pair.forEach(work)
  },
  stop(who) {
    const key = keyFor(who, mixedOf(get().pair))
    workers.get(key)?.terminate()
    workers.delete(key)
    set((s) => ({ sides: { ...s.sides, [key]: 'stopped' } }))
  },
  again(who) {
    const key = keyFor(who, mixedOf(get().pair))
    asked.delete(key)
    set((s) => ({ sides: { ...s.sides, [key]: undefined } }))
    work(who)
  },
  close() {
    workers.forEach((w) => w.terminate())
    workers = new Map()
    asked.clear()
    set({ cell: null, sides: {}, playing: false, time: 0 })
  },
}))
