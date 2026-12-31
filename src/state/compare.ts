/** The two arms next to each other: what was worked out for each, and the clock they share. */
import { create } from 'zustand'
import { compareSide, partsOf } from '../cell/compare.ts'
import type { Job, Side } from '../cell/compare.ts'
import type { Cell } from '../cell/file.ts'
import { checkPart } from '../cell/load.ts'
import { hasWork } from '../cell/shift.ts'
import { robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { itemsAfter } from '../cell/job.ts'
import { currentCell, useCell } from './cell.ts'
import { useLine } from './line.ts'
import { usePlay } from './play.ts'

interface CompareState {
  cell: Cell | null
  /** Null when there is nothing to compare yet. */
  job: Job | null
  pair: [RobotId, RobotId]
  sides: Partial<Record<RobotId, Side | 'failed'>>
  time: number
  playing: boolean
  /** The arm an example wants to see next to its own. */
  wish: RobotId | null
  speed: number
  open: () => void
  choose: (at: 0 | 1, robot: RobotId) => void
  close: () => void
}

/** Only arms are compared. What a humanoid does counts as done, and nobody else is asked to do it. */
function armsPart(cell: Cell): Cell {
  const moves = cell.job?.moves ?? []
  const walks = moves.filter((m) => m.by)
  // The same for a line: here it is seen with an arm that does it.
  if (cell.line?.by) {
    const { by: _, ...line } = cell.line
    return armsPart({ ...cell, line })
  }
  return walks.length ? { ...cell, items: itemsAfter(cell.items, walks), job: { moves: moves.filter((m) => !m.by) } } : cell
}

let workers: Worker[] = []
const asked = new Set<RobotId>()
/** Arms still to be tried when the second one was picked by the app and turns out not to manage the task. */
let next: RobotId[] = []
let first: RobotId | null = null

function work(robot: RobotId) {
  const { cell, job } = useCompare.getState()
  if (!cell || !job || asked.has(robot)) return
  asked.add(robot)
  const own = robot === cell.robot.model
  const { plan, outdated } = usePlay.getState()
  const line = useLine.getState()
  const known = own ? { plan: (!outdated && !plan?.walker && plan) || undefined, kit: (!line.outdated && line.kit) || undefined } : undefined
  const put = (side: Side | 'failed') => {
    useCompare.setState((s) => (s.cell === cell ? { sides: { ...s.sides, [robot]: side } } : s))
    const { pair } = useCompare.getState()
    if (!first || pair[1] !== robot || (side !== 'failed' && !side.why)) return
    // Nobody manages it: then the first one says why.
    const other = next.shift() ?? first
    if (other === first) first = null
    useCompare.setState({ pair: [pair[0], other] })
    work(other)
  }
  const task = { cell, robot, job, known }
  if (typeof Worker === 'undefined') return put(compareSide(task))
  const worker = new Worker(new URL('../cell/compare.worker.ts', import.meta.url), { type: 'module' })
  workers.push(worker)
  const done = () => {
    worker.terminate()
    workers = workers.filter((w) => w !== worker)
  }
  worker.onmessage = (e: MessageEvent<Side>) => {
    put(e.data)
    done()
  }
  worker.onerror = () => {
    put('failed')
    done()
  }
  worker.postMessage(task)
}

export const useCompare = create<CompareState>((set, get) => ({
  cell: null,
  job: null,
  pair: ['ur10e', 'crx5ia'],
  sides: {},
  time: 0,
  playing: false,
  wish: null,
  speed: 1,
  open() {
    const { wish } = get()
    const cell = armsPart(currentCell())
    const { teachTab } = useCell.getState()
    const task = hasWork({ items: cell.items, moves: cell.job?.moves ?? [], route: cell.route })
    const job: Job | null = cell.line && (teachTab === 'line' || !task) ? 'line' : task ? 'task' : null
    const own = cell.robot.model
    // The other arm should at least carry the part. The strongest one that is left does that best.
    const [part] = job ? partsOf(cell, job) : []
    const others = robotIds.filter((r) => r !== own)
    const fits = part ? others.filter((r) => checkPart(part, r, cell.robot.gripper, cell.robot.hand).ok) : others
    const other = wish && wish !== own ? wish : (fits[0] ?? others[0])
    asked.clear()
    first = wish ? null : other
    next = fits.slice(1)
    set({ cell, job, pair: [own, other], sides: {}, time: 0, playing: true, speed: 1 })
    work(own)
    work(other)
  },
  choose(at, robot) {
    first = null
    const pair = [...get().pair] as [RobotId, RobotId]
    if (pair[1 - at] === robot) pair.reverse()
    else pair[at] = robot
    set({ pair, time: 0, playing: true })
    pair.forEach(work)
  },
  close() {
    workers.forEach((w) => w.terminate())
    workers = []
    asked.clear()
    set({ cell: null, sides: {}, playing: false, time: 0 })
  },
}))
