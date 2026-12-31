import type { QualityChoice } from '../state/quality.ts'
import { useCell } from '../state/cell.ts'
import { useCompare } from '../state/compare.ts'
import { humanoidOf } from '../cell/items.ts'
import { HEAVIEST, startPerf } from '../state/perf.ts'
import { useLevel, useStudio } from '../state/store.ts'
import type { Look } from '../state/store.ts'
import { useTour } from '../state/tour.ts'
import { Menu } from './Menu.tsx'
import { startOrbit } from './Orbit.tsx'

const names = { low: 'Low', medium: 'Medium', high: 'High' }
const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)
const ctrl = mac ? '⌘' : 'Ctrl+'

export function Header() {
  const { set } = useStudio()
  const { view, past, future, undo, redo, fitOpen, openFit, teachOpen, openTeach, closeTeach, set: setCell } = useCell()
  // Changes still waiting for their undo step count too.
  return (
    <header className="header">
      <h1>
        <button onClick={() => set({ dialog: 'start' })} title="Start screen and examples">
          Robot Cell Studio
        </button>
      </h1>
      <div className="header-tools">
        <button className="chip chip-teach" aria-pressed={teachOpen} onClick={teachOpen ? closeTeach : openTeach}>
          Teach<span> a task</span>
        </button>
        <button className="chip chip-which" aria-pressed={fitOpen} onClick={() => (fitOpen ? setCell({ fitOpen: false, picking: null }) : openFit())}>
          Which robot fits?
        </button>
        <button className="chip chip-compare" onClick={() => {
            useCompare.setState({ wish: null })
            set({ dialog: 'compare' })
          }}>
          Compare<span> robots</span>
        </button>
        <div className="chips-joined">
          <button className="chip" onClick={undo} disabled={past.length === 0} title={`Undo (${ctrl}Z)`}>
            Undo
          </button>
          <button className="chip" onClick={redo} disabled={future.length === 0} title={`Redo (${ctrl}${mac ? '⇧Z' : 'Y'})`}>
            Redo
          </button>
        </div>
        <div className="segmented view-switch" role="group" aria-label="View">
          <button aria-pressed={view === '3d'} onClick={() => setCell({ view: '3d' })}>
            3D
          </button>
          <button aria-pressed={view === '2d'} onClick={() => setCell({ view: '2d' })}>
            2D
          </button>
        </div>
        <View />
        <button className="chip" onClick={() => set({ dialog: 'cells' })}>
          Cells
        </button>
        <button className="chip chip-share" onClick={() => set({ dialog: 'share' })}>
          Share
        </button>
        <Settings />
      </div>
    </header>
  )
}

const looks: { look: Look; label: string }[] = [
  { look: 'home', label: 'Whole cell' },
  { look: 'front', label: 'Front' },
  { look: 'side', label: 'Side' },
  { look: 'top', label: 'Top' },
]
/** Takes the camera somewhere. From the plan, that means going back to 3D first. */
export function lookFrom(look: Look) {
  if (look !== 'home') useCell.getState().set({ view: '3d' })
  useStudio.getState().resetView(look)
}

function View() {
  const { showReach, theme, set, setTheme } = useStudio()
  return (
    <Menu label="View" className="view-menu">
      {(close) => (
        <>
          <div className="menu-looks" role="group" aria-label="Camera">
            {looks.map(({ look, label }, i) => (
              <button key={look} onClick={() => lookFrom(look)}>
                {label}
                <kbd>{i + 1}</kbd>
              </button>
            ))}
          </div>
          <label className="switch menu-row">
            <span>Show how far the arm reaches</span>
            <input type="checkbox" checked={showReach} onChange={(e) => set({ showReach: e.target.checked })} />
          </label>
          <div className="menu-row menu-plain">
            <span id="studio-name">Studio</span>
            <div className="segmented" role="group" aria-labelledby="studio-name">
              {(['light', 'dark'] as const).map((t) => (
                <button key={t} aria-pressed={theme === t} onClick={() => setTheme(t)}>
                  {t === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          </div>
          <button
            className="menu-row menu-link"
            onClick={() => {
              close()
              startOrbit()
            }}
          >
            Slow orbit, for a recording<kbd>O</kbd>
          </button>
        </>
      )}
    </Menu>
  )
}

function Settings() {
  const { quality, setQuality, showFps, setShowFps, set } = useStudio()
  const { snapping, set: setCell } = useCell()
  const level = useLevel()
  return (
    <Menu label="Settings">
      {(close) => (
        <>
          <label className="menu-row">
            <span>Graphics</span>
            <select value={quality} onChange={(e) => setQuality(e.target.value as QualityChoice)}>
              <option value="auto">Auto ({names[level].toLowerCase()})</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
          <label className="switch menu-row">
            <span>Snap to grid and edges</span>
            <input type="checkbox" checked={snapping} onChange={(e) => setCell({ snapping: e.target.checked })} />
          </label>
          <label className="switch menu-row">
            <span>Show frame rate</span>
            <input type="checkbox" checked={showFps} onChange={(e) => setShowFps(e.target.checked)} />
          </label>
          {showFps && <p className="note-small">The 3D view now draws all the time, so it uses more battery.</p>}
          {[
            { label: 'Test performance', act: () => startPerf(humanoidOf(useCell.getState().items) ? 'humanoid' : HEAVIEST) },
            { label: 'Guided tour', act: () => useTour.getState().start() },
            { label: 'Keyboard, credits and method', act: () => set({ dialog: 'credits' }) },
          ].map(({ label, act }) => (
            <button
              key={label}
              className="menu-row menu-link"
              onClick={() => {
                close()
                act()
              }}
            >
              {label}
            </button>
          ))}
        </>
      )}
    </Menu>
  )
}
