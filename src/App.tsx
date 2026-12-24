import { lazy, Suspense, useEffect } from 'react'
import { catalog } from './robots/catalog.ts'
import { ROBOT } from './cell/check.ts'
import { GRID, TURN_STEP } from './cell/place.ts'
import { resumeCell, startHistory, useCell, watchHistory } from './state/cell.ts'
import { useStudio } from './state/store.ts'
import { watchLine } from './state/line.ts'
import { usePlay, watchPlay } from './state/play.ts'
import { watchSwing } from './state/swing.ts'
import { Cells, openFile } from './ui/Cells.tsx'
import { ControlPanel } from './ui/ControlPanel.tsx'
import { Credits } from './ui/Credits.tsx'
import { Dock } from './ui/Dock.tsx'
import { Header } from './ui/Header.tsx'
import { LineTimeline } from './ui/LineTimeline.tsx'
import { Palette } from './ui/Palette.tsx'
import { Perf } from './ui/Perf.tsx'
import { Plan } from './ui/Plan.tsx'
import { SpecCard } from './ui/SpecCard.tsx'
import { Start, wantsStart } from './ui/Start.tsx'
import { Status } from './ui/Status.tsx'
import { Timeline } from './ui/Timeline.tsx'

// The page and its controls appear while the 3D engine is still downloading.
const Studio = lazy(() => import('./scene/Studio.tsx').then((m) => ({ default: m.Studio })))
const Gallery = lazy(() => import('./ui/Gallery.tsx'))
const FpsBadge = lazy(() => import('./ui/FpsBadge.tsx'))
const Thumb = import.meta.env.DEV ? lazy(() => import('./ui/Thumb.tsx')) : null
const thumb = new URLSearchParams(location.search).get('thumb')

export function App() {
  return Thumb && thumb ? (
    <Suspense>
      <Thumb id={thumb} />
    </Suspense>
  ) : (
    <Main />
  )
}

function Main() {
  const dialog = useStudio((s) => s.dialog)
  const showFps = useStudio((s) => s.showFps)
  const teaching = useCell((s) => s.teachOpen)
  const production = useCell((s) => s.teachTab === 'line')
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get('robot')
    const first = useStudio.getState().robotId
    resumeCell()
    if (!asked && wantsStart()) useStudio.getState().set({ dialog: 'start' })
    const stopSwings = watchSwing()
    const stopPlay = watchPlay()
    const stopLine = watchLine()
    const s = useStudio.getState()
    const other = asked === first && s.robotId !== first
    let stop = () => {}
    let live = true
    void s.selectRobot(other ? first : s.robotId, other ? undefined : s.goal).then(() => {
      if (!live) return
      startHistory()
      stop = watchHistory()
    })
    return () => {
      live = false
      stop()
      stopSwings()
      stopPlay()
      stopLine()
    }
  }, [])
  useShortcuts()
  useFileDrop()
  return (
    <div className="app" data-teach={teaching}>
      <main className="stage">
        <Suspense>
          <Studio />
        </Suspense>
        <Plan />
        <Header />
        <Palette />
        <Status />
        {showFps && (
          <Suspense>
            <FpsBadge />
          </Suspense>
        )}
        <Loading />
        {teaching ? (
          production ? <LineTimeline /> : <Timeline />
        ) : (
          <div className="stage-foot">
            <SpecCard />
            <Dock />
          </div>
        )}
      </main>
      <ControlPanel />
      {dialog === 'gallery' && (
        <Suspense>
          <Gallery />
        </Suspense>
      )}
      {dialog === 'start' && <Start />}
      {dialog === 'credits' && <Credits />}
      {dialog === 'cells' && <Cells />}
      {dialog === 'perf' && <Perf />}
    </div>
  )
}

/** Keys for the editor. They stay quiet while someone types or a dialog is open. */
function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement
      if (at.closest('input:not([type=checkbox]):not([type=range]), select, textarea') || useStudio.getState().dialog) return
      const cell = useCell.getState()
      const { selected: id, items, place } = cell
      const item = items.find((i) => i.id === id)
      const it = item ?? (id === ROBOT ? place : null)
      const key = e.key.toLowerCase()
      const done = () => e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z') return done(), e.shiftKey ? cell.redo() : cell.undo()
        if (key === 'y') return done(), cell.redo()
        if (key === 'd' && item) return done(), cell.duplicate(item.id)
        return
      }
      if (key === 'escape' && cell.picking) return cell.set({ picking: null, draft: null })
      if (cell.teachOpen) {
        const { mode, play, pause, reset } = usePlay.getState()
        if (key === ' ' && !at.closest('button, summary')) return done(), mode === 'playing' ? pause() : play()
        if (key === 'escape' && mode !== 'off') return reset()
      }
      if ((key === 'delete' || key === 'backspace') && cell.point && !item) return done(), cell.removePoint(cell.point)
      if (e.altKey || !it || !id) return
      if (key === 'escape') return cell.set({ selected: null })
      if ((key === 'delete' || key === 'backspace') && item) return done(), cell.remove(id)
      if (key === 'r') return cell.turn(id, it.turn + (e.shiftKey ? -TURN_STEP : TURN_STEP))
      const way = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] }[key]
      if (!way || at.closest('input')) return
      done()
      const step = e.shiftKey ? 0.001 : GRID
      const { snapping } = cell
      useCell.setState({ snapping: false }) // a step is a step, wherever the neighbours are
      cell.move(id, it.x + way[0] * step, it.y + way[1] * step, 0)
      useCell.setState({ snapping })
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}

/** A cell file can be dropped anywhere on the page. */
function useFileDrop() {
  useEffect(() => {
    const over = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault()
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return
      e.preventDefault()
      if (useStudio.getState().dialog === 'perf') return
      void openFile(e.dataTransfer.files[0])
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
}

function Loading() {
  const loading = useStudio((s) => s.loading)
  const failed = useStudio((s) => s.loadError)
  const started = useStudio((s) => s.started)
  const select = useStudio((s) => s.selectRobot)
  if (failed) {
    return (
      <div className="loading" role="alert">
        <p>The {catalog[failed].name} model did not load. Check your connection.</p>
        <button className="button" onClick={() => void select(failed)}>
          Try again
        </button>
      </div>
    )
  }
  if (!loading) return null
  return (
    <div className={started ? 'loading loading-small' : 'loading'} role="status">
      <p>Loading {catalog[loading.id].name}</p>
      <div className="progress">
        <span style={{ transform: `scaleX(${Math.max(0.06, loading.progress)})` }} />
      </div>
    </div>
  )
}
