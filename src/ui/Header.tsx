import type { QualityChoice } from '../state/quality.ts'
import { useLevel, useStudio } from '../state/store.ts'

const names = { low: 'Low', medium: 'Medium', high: 'High' }

export function Header() {
  const { showReach, set, quality, setQuality, resetView } = useStudio()
  const level = useLevel()
  return (
    <header className="header">
      <h1>Robot Cell Studio</h1>
      <div className="header-tools">
        <button className="chip" aria-pressed={showReach} onClick={() => set({ showReach: !showReach })}>
          Show reach
        </button>
        <button className="chip" onClick={resetView}>
          Reset view
        </button>
        <label className="chip chip-select">
          <span>Graphics</span>
          <select value={quality} onChange={(e) => setQuality(e.target.value as QualityChoice)}>
            <option value="auto">Auto ({names[level].toLowerCase()})</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <button className="chip" onClick={() => set({ dialog: 'credits' })}>
          Credits
        </button>
      </div>
    </header>
  )
}
