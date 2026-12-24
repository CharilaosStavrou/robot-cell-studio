import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import { useStudio } from '../state/store.ts'

/** One click swaps the robot. */
export function Dock() {
  const { robotId, loading, selectRobot, set } = useStudio()
  const current = loading?.id ?? robotId
  return (
    <nav className="dock" aria-label="Choose a robot">
      {robotIds.map((id) => (
        <button key={id} className="dock-item" aria-pressed={id === current} onClick={() => void selectRobot(id)}>
          <img src={`/thumbs/${id}.webp`} alt="" width="160" height="160" />
          <span>{catalog[id].short ?? catalog[id].name}</span>
        </button>
      ))}
      <button className="dock-more" onClick={() => set({ dialog: 'gallery' })}>
        View all
      </button>
    </nav>
  )
}
