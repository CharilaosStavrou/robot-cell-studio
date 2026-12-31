/**
 * The plan of the taught task and its playback. A plan belongs to one exact cell: as soon as
 * anything it depends on changes, it is outdated, playback stops, and a new one is made in the
 * background. Playing never changes the cell itself, so it leaves no undo steps.
 */
import { create } from 'zustand'
import type { Fix } from '../cell/fixes.ts'
import { MAX_MOVES } from '../cell/job.ts'
import { loadEngine } from '../cell/walker.ts'
import { runPlan } from '../cell/runPlan.ts'
import type { PlanMessage } from '../cell/runPlan.ts'
import { hasWork } from '../cell/shift.ts'
import { frameAt } from '../cell/planner.ts'
import type { Failure, Frame, Plan, PlanInput, PlanResult } from '../cell/planner.ts'
import { useCell } from './cell.ts'
import { storedPlan } from './stored.ts'
import { useStudio } from './store.ts'

export const SPEEDS = [0.25, 0.5, 1, 2, 4]

/** Something else to show than the plan of the task: a production run. */
export interface Stage {
  seconds: number
  frameAt: (time: number) => Frame
}

interface PlayState {
  plan: Plan | null
  failure: Failure | null
  /** Null while they are still being looked for. */
  fixes: Fix[] | null
  /** The cell changed after this plan was made. */
  outdated: boolean
  planning: boolean
  /** The user stopped the planning. It begins again with the next change, or when asked to. */
  stopped: boolean
  /** Moves planned so far, with the share of the one it is at. */
  done: number
  /** What plays instead of the plan, while production is open. It says nothing while it is not ready. */
  stage: Stage | 'none' | null
  /** Off means that the cell is shown as it is. */
  mode: 'off' | 'playing' | 'paused'
  /** Seconds since the start, in the time of the robot. */
  time: number
  speed: number
  /** Play as soon as the plan is there. */
  wanted: boolean

  play: () => void
  pause: () => void
  /** Puts the arm and every part back where they were. */
  reset: () => void
  seek: (time: number) => void
  setSpeed: (speed: number) => void
  playWhenReady: () => void
  /** Stops a planning that takes too long, and starts it again. */
  cancel: () => void
  retry: () => void
}

export const usePlay = create<PlayState>((set, get) => ({
  plan: null,
  failure: null,
  fixes: null,
  outdated: false,
  planning: false,
  stopped: false,
  done: 0,
  stage: null,
  mode: 'off',
  time: 0,
  speed: 1,
  wanted: false,

  play() {
    const { time } = get()
    const shown = playable(get())
    set({ wanted: false }) // first, because what follows wakes the watcher below
    if (!shown) return
    useStudio.getState().recall()
    useCell.getState().set({ picking: null, draft: null })
    set({ mode: 'playing', time: time >= shown.seconds ? 0 : time })
  },
  pause: () => get().mode === 'playing' && set({ mode: 'paused' }),
  reset: () => set({ mode: 'off', time: 0, wanted: false }),
  seek(time) {
    const { mode } = get()
    const shown = playable(get())
    if (!shown) return
    set({ time: Math.min(shown.seconds, Math.max(0, time)), mode: mode === 'off' ? 'paused' : mode })
  },
  setSpeed: (speed) => set({ speed }),
  playWhenReady: () => {
    set({ wanted: true })
    look()
  },
  cancel() {
    if (!get().planning) return
    clearTimeout(timer)
    drop()
    set({ planning: false, stopped: true, wanted: false, plan: null, failure: null, fixes: null })
  },
  retry() {
    if (!get().stopped) return
    set({ stopped: false, planning: true, outdated: true, done: 0 })
    planned = JSON.stringify(inputNow())
    start(inputNow())
  },
}))

/** What Play would show now, if anything is ready. */
const playable = ({ stage, plan, outdated }: PlayState): { seconds: number } | null => (stage === null ? (outdated ? null : plan) : stage === 'none' ? null : stage)

let last: { from: Plan | Stage; time: number; frame: Frame } | null = null
/** What to show instead of the cell, or null when nothing plays. */
export function shownFrame({ mode, plan, stage, time } = usePlay.getState()): Frame | null {
  const from = stage ?? plan
  if (mode === 'off' || !from || from === 'none') return null
  if (last?.from !== from || last.time !== time) last = { from, time, frame: 'frameAt' in from ? from.frameAt(time) : frameAt(from, time) }
  return last.frame
}
export const useFrameNow = () => usePlay(shownFrame)
export const isPlaying = () => usePlay.getState().mode !== 'off'

/** Moves playback on. Returns false when there is nothing left to do. */
export function advancePlay(dt: number): boolean {
  const { mode, time, speed } = usePlay.getState()
  const plan = playable(usePlay.getState())
  if (mode !== 'playing' || !plan) return false
  const next = time + dt * speed
  usePlay.setState(next < plan.seconds ? { time: next } : { time: plan.seconds, mode: 'paused' })
  return next < plan.seconds
}

const inputNow = (): PlanInput => {
  const { items, place, job, route } = useCell.getState()
  const { robotId, gripper, hand, closed, goal } = useStudio.getState()
  return { robot: robotId, gripper, ...(hand && { hand }), closed, joints: goal, place, items, moves: job.moves.slice(0, MAX_MOVES), ...(route && { route }) }
}

let worker: Worker | null = null
/** Which of the two workers it is: the one for the arm, or the one that also knows the humanoids. */
let knows: 'arm' | 'humanoid' = 'arm'
let busy = false
/** A worker cannot be told to stop, so it is thrown away. */
const drop = () => {
  worker?.terminate()
  worker = null
  busy = false
}
let timer = 0
let planned = ''
let look = () => {}

const hear = (message: PlanMessage) => {
  if (message.kind === 'progress') return usePlay.setState({ done: message.done })
  if (message.kind === 'fixes') {
    busy = false
    return usePlay.setState({ fixes: message.fixes })
  }
  const { result } = message
  if (result.ok) busy = false
  if (result.ok && result.plan.walker) {
    // What moves the humanoid may still be on its way.
    const asked = planned
    void loadEngine().then(
      () => planned === asked && show(result),
      () => usePlay.setState({ planning: false, fixes: [], failure: { ok: false, cause: 'way', move: 0, blocker: null, why: 'The model of the humanoid did not load. Check your connection and change something to try again.' } }),
    )
  } else show(result)
}
function show(result: PlanResult) {
  usePlay.setState({
    planning: false,
    stopped: false,
    outdated: false,
    plan: result.ok ? result.plan : null,
    failure: result.ok ? null : result,
    fixes: null,
  })
  look()
}

function start(input: PlanInput) {
  if (typeof Worker === 'undefined') {
    if (!input.moves.some((m) => m.by)) return runPlan(input, hear)
    return void import('../humanoid/crew.ts').then(({ planAll }) => runPlan(input, hear, planAll))
  }
  const ready = storedPlan(input)
  if (!ready) return work(input)
  const asked = planned
  void ready.then((plan) => {
    if (planned !== asked) return // the cell has changed since
    if (plan) hear({ kind: 'result', result: { ok: true, plan } })
    else work(input)
  })
}
function work(input: PlanInput) {
  // One that still works on an old cell is replaced.
  const needs = input.moves.some((m) => m.by) ? 'humanoid' : 'arm'
  if (busy || needs !== knows) drop()
  if (!worker) {
    knows = needs
    worker =
      needs === 'humanoid'
        ? new Worker(new URL('../cell/humanoid.worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('../cell/plan.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<PlanMessage>) => hear(e.data)
    worker.onerror = () => {
      busy = false
      worker = null
      planned = ''
      usePlay.setState({ planning: false, fixes: [], failure: { ok: false, cause: 'way', move: 0, blocker: null, why: 'Planning stopped because of an error in the app. Change something to try again.' } })
    }
  }
  busy = true
  worker.postMessage(input)
}

/** Keeps the plan in step with the cell, and playback running. */
export function watchPlay(): () => void {
  let frame = 0
  let before = 0
  const tick = (now: number) => {
    const more = advancePlay(Math.min(0.1, Math.max(0, now - before) / 1000))
    before = now
    frame = more ? requestAnimationFrame(tick) : 0
  }
  let seen: unknown[] = []
  look = () => {
    const cell = useCell.getState()
    const studio = useStudio.getState()
    const now = [cell.items, cell.place, cell.job, cell.route, studio.robotId, studio.gripper, studio.hand, studio.closed, studio.goal]
    if (now.some((v, i) => v !== seen[i])) {
      seen = now
      const input = inputNow()
      const key = JSON.stringify(input)
      if (key !== planned) {
        clearTimeout(timer)
        planned = ''
        if (!hasWork(input)) {
          planned = key
          usePlay.setState({ plan: null, failure: null, fixes: null, outdated: false, planning: false, stopped: false, mode: 'off', time: 0 })
        } else {
          usePlay.setState({ outdated: true, planning: true, stopped: false, done: 0, mode: 'off', time: 0 })
          const later = () => {
            const { moving } = useCell.getState()
            const { dragging, change, loading } = useStudio.getState()
            // Wait until the user lets go and the arm stands still.
            if (moving || dragging || change?.phase === 'moving' || change?.phase === 'waiting' || loading) {
              timer = window.setTimeout(later, 60)
              return
            }
            const latest = inputNow()
            planned = JSON.stringify(latest)
            start(latest)
          }
          // An example brings its plan along, so there is nothing to wait for.
          if (typeof Worker !== 'undefined' && storedPlan(input)) later()
          else timer = window.setTimeout(later, 250)
        }
      }
    }
    const { wanted, outdated, failure, stage } = usePlay.getState()
    if (wanted && playable(usePlay.getState()) && !studio.loading && studio.started) usePlay.getState().play()
    else if (wanted && failure && !outdated && !stage) usePlay.setState({ wanted: false })
    // Read again: Play above may just have started the clock.
    const { mode } = usePlay.getState()
    if (mode === 'playing' && !frame) {
      before = performance.now()
      frame = requestAnimationFrame(tick)
    } else if (mode === 'off' && frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }
  const stops = [useCell.subscribe(() => look()), useStudio.subscribe(() => look()), usePlay.subscribe(() => look())]
  look()
  return () => {
    stops.forEach((s) => s())
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    look = () => {}
  }
}
