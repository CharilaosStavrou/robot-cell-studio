import { useEffect, useRef, useState } from 'react'
import type { QualityChoice } from '../state/quality.ts'
import { useCell } from '../state/cell.ts'
import { startPerf } from '../state/perf.ts'
import { useLevel, useStudio } from '../state/store.ts'

const names = { low: 'Low', medium: 'Medium', high: 'High' }
const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)
const ctrl = mac ? '⌘' : 'Ctrl+'

export function Header() {
  const { showReach, set, resetView } = useStudio()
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
        {view === '3d' && (
          <button className="chip chip-reach" aria-pressed={showReach} onClick={() => set({ showReach: !showReach })}>
            Reach
          </button>
        )}
        <button className="chip chip-fit" onClick={resetView}>
          Fit view
        </button>
        <button className="chip" onClick={() => set({ dialog: 'cells' })}>
          Cells
        </button>
        <Settings />
      </div>
    </header>
  )
}

function Settings() {
  const { quality, setQuality, showFps, setShowFps, set } = useStudio()
  const { snapping, set: setCell } = useCell()
  const level = useLevel()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className="settings" ref={root}>
      <button className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>
        Settings
      </button>
      {open && (
        <div className="menu">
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
          <button
            className="menu-row menu-link"
            onClick={() => {
              setOpen(false)
              void startPerf()
            }}
          >
            Test performance
          </button>
          <button
            className="menu-row menu-link"
            onClick={() => {
              setOpen(false)
              set({ dialog: 'credits' })
            }}
          >
            Credits and method
          </button>
        </div>
      )}
    </div>
  )
}
