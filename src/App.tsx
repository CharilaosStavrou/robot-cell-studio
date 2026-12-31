import { lazy, Suspense, useEffect, useState } from 'react'
import { catalog } from './robots/catalog.ts'
import { ROBOT } from './cell/check.ts'
import { isShared, readLink } from './cell/share.ts'
import { GRID, TURN_STEP } from './cell/place.ts'
import { mirOf, nodesOf } from './cell/route.ts'
import { surfaces } from './cell/items.ts'
import { writeCell } from './cell/file.ts'
import { currentCell, nameOf, resumeCell, startHistory, useCell, watchHistory } from './state/cell.ts'
import { useStudio } from './state/store.ts'
import { watchLine } from './state/line.ts'
import { usePlay, watchPlay } from './state/play.ts'
import { watchSwing } from './state/swing.ts'
import { Cells, openFile } from './ui/Cells.tsx'
import { ControlPanel } from './ui/ControlPanel.tsx'
import { Credits } from './ui/Credits.tsx'
import { Dock } from './ui/Dock.tsx'
import { Header, lookFrom } from './ui/Header.tsx'
import { LineTimeline } from './ui/LineTimeline.tsx'
import { Orbit, startOrbit } from './ui/Orbit.tsx'
import { Palette } from './ui/Palette.tsx'
import { Perf } from './ui/Perf.tsx'
import { Plan } from './ui/Plan.tsx'
import { Shared, offerShared } from './ui/Shared.tsx'
import { SpecCard } from './ui/SpecCard.tsx'
import { Start, picturesSeen, wantsStart } from './ui/Start.tsx'
import { Status } from './ui/Status.tsx'
import { Timeline } from './ui/Timeline.tsx'
import { Broken, Catch, No3d, Stopped, has3d } from './ui/Trouble.tsx'

// The page and its controls appear while the 3D engine is still downloading.
const loadStudio = () => import('./scene/Studio.tsx').then((m) => ({ default: m.Studio }))
const Studio = lazy(loadStudio)
const Compare = lazy(() => import('./ui/Compare.tsx'))
const Share = lazy(() => import('./ui/Share.tsx'))
const Tour = lazy(() => import('./ui/Tour.tsx').then((m) => ({ default: m.Tour })))
const Gallery = lazy(() => import('./ui/Gallery.tsx'))
const FpsBadge = lazy(() => import('./ui/FpsBadge.tsx'))
const Thumb = import.meta.env.DEV ? lazy(() => import('./ui/Thumb.tsx')) : null
const thumb = new URLSearchParams(location.search).get('thumb')
/** A first look at the humanoids with a fixed layout, until they are part of the cell. */
const HumanoidSlice = lazy(() => import('./ui/HumanoidSlice.tsx'))
const humanoidSlice = new URLSearchParams(location.search).has('humanoids')

export function App() {
  if (humanoidSlice) {
    return (
      <Catch instead={<Broken />}>
        <Suspense>
          <HumanoidSlice />
        </Suspense>
      </Catch>
    )
  }
  return Thumb && thumb ? (
    <Suspense>
      <Thumb id={thumb} />
    </Suspense>
  ) : (
    <Catch instead={<Broken />}>
      <Main />
    </Catch>
  )
}

/** A phone gets a picture behind the start screen. The 3D engine loads in the meantime and starts with the first cell. */
const small = matchMedia('(max-width: 860px)').matches
const can3d = has3d()

function Main() {
  const swapping = useStudio((s) => s.loading !== null)
  const dialog = useStudio((s) => s.dialog)
  const showFps = useStudio((s) => s.showFps)
  const teaching = useCell((s) => s.teachOpen)
  const production = useCell((s) => s.teachTab === 'line')
  const orbit = useStudio((s) => s.orbit)
  const [awake, setAwake] = useState(can3d && !small)
  useEffect(() => {
    if (can3d && dialog !== 'start') setAwake(true)
  }, [dialog])
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get('robot')
    const first = useStudio.getState().robotId
    resumeCell()
    const shared = isShared(location.hash)
    if (!asked && !shared && wantsStart()) useStudio.getState().set({ dialog: 'start' })
    else setAwake(can3d)
    const stopSwings = watchSwing()
    const stopPlay = watchPlay()
    const stopLine = watchLine()
    const s = useStudio.getState()
    const other = asked === first && s.robotId !== first
    let stop = () => {}
    let live = true
    const robotThere = async () => {
      if (small && useStudio.getState().dialog === 'start') {
        await new Promise((r) => setTimeout(r)) // the start screen has to be drawn first
        await picturesSeen()
        void loadStudio()
        // The visitor may have opened an example meanwhile, which brings its own arm.
        const now = useStudio.getState()
        if (now.loading) return new Promise<void>((r) => {
          const stop = useStudio.subscribe((n) => !n.loading && (stop(), r()))
        })
        if (now.started) return
        return now.selectRobot(now.robotId, now.goal)
      }
      return s.selectRobot(other ? first : s.robotId, other ? undefined : s.goal)
    }
    void robotThere().then(() => {
      if (!live) return
      startHistory()
      stop = watchHistory()
      void openLink()
    })
    window.addEventListener('hashchange', openLink)
    return () => {
      live = false
      window.removeEventListener('hashchange', openLink)
      stop()
      stopSwings()
      stopPlay()
      stopLine()
    }
  }, [])
  useShortcuts()
  useFileDrop()
  return (
    <div className="app" data-teach={teaching} data-clean={orbit}>
      <main className="stage">
        {awake && (
          <Catch instead={<No3d />}>
            <Suspense>
              <Studio />
            </Suspense>
          </Catch>
        )}
        {!can3d && <No3d />}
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
      {dialog === 'shared' && <Shared />}
      <Stopped />
      <Suspense>
        {/* Both read the whole cell once, so its arm has to be there. */}
        {dialog === 'compare' && !swapping && <Compare />}
        {dialog === 'share' && !swapping && <Share />}
        {dialog === 'tour' && <Tour />}
      </Suspense>
      {orbit && <Orbit />}
    </div>
  )
}

/** Opens the cell in the address, if there is one. It counts as an unknown file, and never replaces work without asking. */
async function openLink() {
  if (!isShared(location.hash)) return
  const result = await readLink(location.hash)
  // The address is done with. Left there, it would open again with every reload.
  history.replaceState(null, '', location.pathname + location.search)
  const { items, open, say } = useCell.getState()
  if (!result.ok) return say(`${result.message} Your cell has not changed.`, true)
  // Your own link, opened again, has nothing to ask.
  if (items.length && writeCell(currentCell()) !== writeCell(result.cell)) return offerShared(result.cell)
  useStudio.getState().set({ dialog: null })
  open(result.cell)
  say(`Opened "${result.cell.name}" from the link`)
}

/** The object that Enter will choose, while the app waits for one. */
let aim: string | null = null

/** Keys for the editor. They stay quiet while someone types or a dialog is open. */
function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement
      if (at.closest('input:not([type=checkbox]):not([type=range]), select, textarea') || useStudio.getState().dialog || useStudio.getState().orbit) return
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
      if (!e.altKey && !cell.picking) {
        const look = (['home', 'front', 'side', 'top'] as const)[Number(key) - 1]
        if (look) return done(), lookFrom(look)
        if (key === 'o') return done(), startOrbit()
      }
      // Without a mouse: N goes from object to object, and Enter answers a question like "click the box".
      if (key === 'n' && !e.altKey && cell.picking !== 'path' && usePlay.getState().mode === 'off') {
        const boxes = cell.picking === 'part' || cell.picking === 'job-part'
        const all = items.filter((i) => (cell.picking ? (boxes ? i.kind === 'box' : surfaces(i).length > 0 && i.id !== cell.draft) : true)).map((i) => i.id)
        if (!cell.picking) all.push(ROBOT)
        if (!all.length) return
        const now = all.indexOf(aim ?? id ?? '')
        const next = all[(now + (e.shiftKey ? -1 : 1) + all.length + (now < 0 && e.shiftKey ? 1 : 0)) % all.length]
        done()
        if (!cell.picking) return cell.set({ selected: next })
        aim = next
        return cell.say(`${nameOf(next)}. Press Enter to choose it.`)
      }
      if (key === 'enter' && cell.picking && (aim || !at.closest('button, a, summary'))) {
        if (cell.picking === 'path') {
          const nodes = mirOf(items) ? nodesOf(mirOf(items)!, cell.route ?? { points: [] }) : []
          const last = nodes.at(-1)
          if (last) return done(), cell.addPoint(last.x + 1, last.y)
        } else if (aim) {
          done()
          cell.pick(aim)
          aim = null
          return
        }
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
