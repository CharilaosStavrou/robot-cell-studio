/**
 * The performance test: plays the example that is hardest to draw for 15 seconds and measures
 * how often the picture was drawn. The cell of the user is only put aside and comes back as it was.
 */
import { create } from 'zustand'
import { examples } from '../cell/examples.ts'
import { cameraMemory } from '../scene/memory.ts'
import { borrowCell, useCell } from './cell.ts'
import { useLine } from './line.ts'
import { usePlay } from './play.ts'
import type { QualityChoice, QualityLevel } from './quality.ts'
import { useStudio } from './store.ts'

/**
 * Measured: of the examples without a humanoid, this one has the most triangles, and it is among
 * the slowest to draw. The one with a humanoid has more, but its model is loaded only when it is asked for.
 */
export const HEAVIEST = 'full-line'
export const SECONDS = 15
const WARM_UP = 2
/** The run starts here, where the mobile robot has brought its parts and the arm begins to work. */
const FROM = 4

export interface PerfResult {
  /** Title of the example. */
  title?: string
  average: number
  lowest: number
  /** Milliseconds of the slowest single frame. */
  slowest: number
  quality: QualityChoice
  /** The level at the start and at the end. Auto may lower it on the way. */
  levels: [QualityLevel, QualityLevel]
  card: string
  pixels: string
}

/** Average and lowest frames per second. The lowest is that of the slowest stretch of one second. */
export function frameStats(times: readonly number[]): { average: number; lowest: number; slowest: number } | null {
  const n = times.length
  if (n < 2 || times[n - 1] - times[0] < 1000) return null
  const average = ((n - 1) * 1000) / (times[n - 1] - times[0])
  let [lowest, slowest] = [Infinity, 0]
  for (let i = 0, j = 0; i < n - 1; i++) {
    slowest = Math.max(slowest, times[i + 1] - times[i])
    while (j < n && times[j] - times[i] < 1000) j++
    if (j < n) lowest = Math.min(lowest, ((j - i) * 1000) / (times[j] - times[i]))
  }
  return { average, lowest, slowest }
}

interface PerfState {
  /** Title of the example that is played. */
  title: string
  phase: 'off' | 'prepare' | 'warm' | 'run' | 'done' | 'failed'
  /** Seconds left of the measurement. */
  left: number
  why: string
  result: PerfResult | null
  /** What the browser calls the graphics card. */
  card: string
}
export const usePerf = create<PerfState>(() => ({ title: '', phase: 'off', left: SECONDS, why: '', result: null, card: '' }))

let giveBack: (() => void) | null = null
let times: number[] = []
let start = 0
let first: QualityLevel = 'low'
let stops: (() => void)[] = []

const levelNow = () => {
  const { quality, autoLevel } = useStudio.getState()
  return quality === 'auto' ? autoLevel : quality
}

/** Another example can be asked for, to compare the two on one computer. */
export function startPerf(id: string = HEAVIEST) {
  if (giveBack) return
  const studio = useStudio.getState()
  if (studio.loading || !studio.started) return useCell.getState().say('Wait until the robot has loaded.')
  const { cell, title } = examples.find((e) => e.id === id)!
  usePlay.getState().reset()
  const playSpeed = usePlay.getState().speed
  const camera = cameraMemory.keep?.()
  const cellBack = borrowCell(structuredClone(cell))
  const { showReach } = studio
  const { what } = useLine.getState()
  useLine.getState().setWhat(null)
  studio.set({ dialog: 'perf', showReach: false })
  usePerf.setState({ title, phase: 'prepare', left: SECONDS, why: '', result: null })
  studio.resetView()
  giveBack = () => {
    usePlay.getState().reset()
    usePlay.setState({ speed: playSpeed })
    cellBack()
    useLine.getState().setWhat(what)
    useStudio.getState().set({ showReach })
    // After the camera has heard about the change of cell.
    requestAnimationFrame(() => requestAnimationFrame(() => camera?.()))
  }
  const ready = () => {
    const { phase } = usePerf.getState()
    const { run, outdated, failure } = useLine.getState()
    const { loading, loadError } = useStudio.getState()
    if (phase !== 'prepare') return
    if (loadError || (failure && !outdated)) return fail('The example could not be prepared.')
    const { stage, plan, outdated: old } = usePlay.getState()
    if (loading || (cell.line ? !run || outdated || stage === 'none' || !stage : old || !plan)) return
    times = []
    start = 0
    usePerf.setState({ phase: 'warm' }) // first, because playback wakes this function again
    usePlay.setState({ speed: 1 })
    usePlay.getState().seek(FROM)
    usePlay.getState().play()
  }
  const hidden = () => document.hidden && usePerf.getState().phase !== 'done' && fail('The page went into the background, where nothing is drawn. Please start again.')
  document.addEventListener('visibilitychange', hidden)
  stops = [useLine.subscribe(ready), useStudio.subscribe(ready), usePlay.subscribe(ready), () => document.removeEventListener('visibilitychange', hidden)]
  ready()
}

function finish() {
  stops.forEach((s) => s())
  stops = []
  const back = giveBack
  giveBack = null
  back?.()
}
function fail(why: string) {
  finish()
  usePerf.setState({ phase: 'failed', why })
}
/** Closes the test, or stops it before it is done. */
export function endPerf() {
  finish()
  usePerf.setState({ phase: 'off' })
  useStudio.getState().set({ dialog: null })
}

export function countFrame(now: number, pixels: string) {
  const { phase, left, card } = usePerf.getState()
  start ||= now
  if (phase === 'warm') {
    if (now - start < WARM_UP * 1000) return
    first = levelNow()
    times = [now]
    usePerf.setState({ phase: 'run', left: SECONDS })
    return
  }
  if (phase !== 'run') return
  times.push(now)
  const passed = now - times[0]
  const rest = Math.max(0, Math.ceil(SECONDS - passed / 1000))
  if (rest !== left) usePerf.setState({ left: rest })
  if (passed < SECONDS * 1000) return
  const stats = frameStats(times)!
  const result: PerfResult = { title: usePerf.getState().title, ...stats, quality: useStudio.getState().quality, levels: [first, levelNow()], card, pixels }
  // Not while the scene is being drawn.
  setTimeout(() => {
    if (usePerf.getState().phase !== 'run') return
    finish()
    usePerf.setState({ phase: 'done', result })
  })
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export function qualityText({ quality, levels: [a, b] }: PerfResult): string {
  if (quality !== 'auto') return cap(b)
  return a === b ? `${cap(b)}, chosen automatically` : `${cap(b)}. Auto lowered it from ${a} during the test`
}
export const cardText = (card: string) => card || 'The browser does not say'
export const perfText = (r: PerfResult) =>
  [
    `Robot Cell Studio performance test, ${SECONDS} seconds${r.title ? ` of "${r.title}"` : ''}`,
    `Average: ${Math.round(r.average)} FPS`,
    `Lowest: ${Math.round(r.lowest)} FPS`,
    `Slowest frame: ${Math.round(r.slowest)} ms`,
    `Quality: ${qualityText(r)}`,
    `Graphics card: ${cardText(r.card)}`,
    `Picture: ${r.pixels} pixels`,
  ].join('\n')
