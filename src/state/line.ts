/**
 * The production run of the cell, and the "what if" beside it. It is worked out in the
 * background while the production panel is open, and again whenever something changes.
 */
import { create } from 'zustand'
import type { Kit, LineInput } from '../cell/acts.ts'
import { lineFrame } from '../cell/lineFrame.ts'
import type { LineFrame } from '../cell/lineFrame.ts'
import type { Failure } from '../cell/planner.ts'
import type { Run } from '../cell/production.ts'
import { resultOf, runLine } from '../cell/runLine.ts'
import type { LineJob, LineMessage, Result, What } from '../cell/runLine.ts'
import { useCell } from './cell.ts'
import { shownFrame, usePlay } from './play.ts'
import { storedKit } from './stored.ts'
import { useStudio } from './store.ts'

interface LineState {
  /** The movements and the run they belong to. Null until they are ready. */
  kit: Kit | null
  run: Run | null
  result: Result | null
  failure: Failure | null
  /** The results still belong to an older setup. */
  outdated: boolean
  working: boolean
  progress: { done: number; of: number; after: boolean } | null
  /** One changed value, and what comes of it. */
  what: What | null
  after: Result | null
  afterFailure: Failure | null
  setWhat: (what: What | null) => void
}

export const useLine = create<LineState>((set) => ({
  kit: null,
  run: null,
  result: null,
  failure: null,
  outdated: false,
  working: false,
  progress: null,
  what: null,
  after: null,
  afterFailure: null,
  setWhat: (what) => set({ what, ...(what ? {} : { after: null, afterFailure: null }) }),
}))

/** The line as it is shown now, or null when something else or nothing plays. */
export function lineNow(): LineFrame | null {
  const frame = shownFrame()
  return frame && 'line' in frame ? (frame as LineFrame) : null
}

const inputNow = (): LineInput | null => {
  const { items, place, route, line } = useCell.getState()
  const { robotId, gripper, hand, goal } = useStudio.getState()
  return line ? { robot: robotId, gripper, ...(hand && { hand }), joints: goal, place, items, line, ...(route && { route }) } : null
}

let worker: Worker | null = null
let busy = false
const hear = (m: LineMessage) => {
  if (m.kind === 'progress') return useLine.setState({ progress: m })
  if (m.kind === 'done') {
    busy = false
    return useLine.setState({ working: false, progress: null })
  }
  if (m.kind === 'failure') {
    if (m.after) return useLine.setState({ after: null, afterFailure: m.failure })
    return useLine.setState({ kit: null, run: null, result: null, failure: m.failure, outdated: false, after: null })
  }
  if (m.kind === 'after') return useLine.setState({ after: m.result, afterFailure: null })
  // A "what if" works the line itself out again too. Nothing changed there, so what plays goes on.
  const { result, outdated } = useLine.getState()
  if (result && !outdated) return
  useLine.setState({ kit: m.kit, run: m.run, result: m.result, failure: null, outdated: false })
}
function start(job: LineJob, current: () => boolean) {
  if (typeof Worker === 'undefined') return runLine(job, hear)
  const ready = job.what ? null : storedKit(job.input)
  if (!ready) return work(job)
  void ready.then((kit) => {
    if (!current()) return // the cell has changed since
    if (!kit) return work(job)
    hear({ kind: 'result', kit, ...resultOf(kit) })
    hear({ kind: 'done' })
  })
}
function work(job: LineJob) {
  if (busy) {
    worker?.terminate()
    worker = null
  }
  if (!worker) {
    worker = new Worker(new URL('../cell/line.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<LineMessage>) => hear(e.data)
    worker.onerror = () => {
      busy = false
      worker = null
      useLine.setState({ working: false, progress: null, failure: { ok: false, cause: 'way', move: 0, blocker: null, why: 'Working out the production stopped because of an error in the app. Change something to try again.' } })
    }
  }
  busy = true
  worker.postMessage(job)
}

/** Keeps the production run in step with the cell while its panel is open. */
export function watchLine(): () => void {
  let timer = 0
  let asked = ''
  let seen: unknown[] = []
  let stage: { run: Run; seconds: number; frameAt: (t: number) => LineFrame } | null = null
  const show = () => {
    const { teachOpen, teachTab } = useCell.getState()
    const { kit, run, result, outdated } = useLine.getState()
    const open = teachOpen && teachTab === 'line'
    const ready = kit && run && result && !outdated
    if (ready && stage?.run !== run) stage = { run, seconds: run.seconds, frameAt: (t) => lineFrame(kit, run, result.line, t) }
    const next = !open ? null : ready ? stage : 'none'
    const { stage: now, mode } = usePlay.getState()
    if (now === next) return
    // Another setup starts from the beginning.
    usePlay.setState({ stage: next, ...(mode !== 'off' || (now === null) !== (next === null) ? { mode: 'off', time: 0 } : {}), ...((now === null) !== (next === null) && { speed: 1 }) })
  }
  const look = () => {
    const cell = useCell.getState()
    const studio = useStudio.getState()
    const { what } = useLine.getState()
    const open = cell.teachOpen && cell.teachTab === 'line'
    const now = [cell.items, cell.place, cell.route, cell.line, studio.robotId, studio.gripper, studio.hand, studio.goal, what, open]
    if (now.some((v, i) => v !== seen[i])) {
      seen = now
      const input = inputNow()
      if (!input) {
        clearTimeout(timer)
        asked = ''
        if (useLine.getState().kit || useLine.getState().failure || useLine.getState().what) useLine.setState({ kit: null, run: null, result: null, failure: null, outdated: false, what: null, after: null, afterFailure: null })
      } else if (open && JSON.stringify([input, what]) !== asked) {
        clearTimeout(timer)
        const [before] = asked ? (JSON.parse(asked) as [LineInput]) : [null]
        // Another "what if" leaves the line itself as it is.
        const same = before !== null && JSON.stringify(before) === JSON.stringify(input)
        useLine.setState({ working: true, progress: null, after: null, afterFailure: null, ...(!same && { outdated: true }) })
        asked = ''
        const later = () => {
          const { moving } = useCell.getState()
          const { dragging, change, loading } = useStudio.getState()
          if (moving || dragging || change?.phase === 'moving' || change?.phase === 'waiting' || loading) {
            timer = window.setTimeout(later, 60)
            return
          }
          const latest = inputNow()
          if (!latest) return
          const job = { input: latest, what: useLine.getState().what }
          const own = (asked = JSON.stringify([job.input, job.what]))
          start(job, () => asked === own)
        }
        if (typeof Worker !== 'undefined' && !what && storedKit(input)) later()
        else timer = window.setTimeout(later, 300)
      }
    }
    show()
  }
  const stops = [useCell.subscribe(look), useStudio.subscribe(look), useLine.subscribe(look)]
  look()
  return () => {
    stops.forEach((s) => s())
    clearTimeout(timer)
  }
}

/** What stands in the way of the task, or of the production run when that is open. */
export function useBlocker(): string | null {
  const production = useCell((s) => s.teachTab === 'line')
  const task = usePlay((s) => (s.outdated ? null : (s.failure?.blocker ?? null)))
  const line = useLine((s) => (s.outdated ? null : (s.failure?.blocker ?? null)))
  return production ? line : task
}
