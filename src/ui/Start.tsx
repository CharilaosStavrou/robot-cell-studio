import { examples } from '../cell/examples.ts'
import type { Example } from '../cell/examples.ts'
import { useCell } from '../state/cell.ts'
import { usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { Modal } from './Modal.tsx'

const SEEN = 'rcs-start-seen'
/** The start screen opens once per visit. After that, the name of the app opens it. */
export function wantsStart(): boolean {
  try {
    if (sessionStorage.getItem(SEEN)) return false
    sessionStorage.setItem(SEEN, '1')
    return true
  } catch {
    return true // storage can be blocked
  }
}

export function Start() {
  const { name, items, open, clear, set } = useCell()
  const close = () => useStudio.getState().set({ dialog: null })
  const show = ({ cell, plays }: Example) => {
    open(structuredClone(cell))
    // Start with the problem in view: the part and its load.
    set({ selected: cell.task?.part ?? null, view: '3d' })
    close()
    if (plays) usePlay.getState().playWhenReady()
  }
  return (
    <Modal title="Robot Cell Studio" className="start">
      <p className="lead">Design a robot cell with real robot models, find out which arm can do the job, and teach it a task without code.</p>
      <div className="start-own">
        {items.length > 0 && (
          <button className="button button-main" onClick={close}>
            Continue with {name}
          </button>
        )}
        <button
          className={`button${items.length ? '' : ' button-main'}`}
          onClick={() => {
            if (items.length) clear()
            close()
          }}
        >
          {items.length ? 'New empty cell' : 'Start with an empty cell'}
        </button>
      </div>
      <h3>Or open an example</h3>
      {examples.map((e) => (
        <button key={e.id} className="example" onClick={() => show(e)}>
          <img src={`/examples/${e.id}.webp`} alt="" width="576" height="360" />
          <span>
            <strong>{e.title}</strong>
            {e.text}
            {e.plays && <em>Click to watch it</em>}
          </span>
        </button>
      ))}
      <p className="note-small">
        {items.length > 0 && 'Your open cell comes back with Undo. '}
        Not affiliated with the robot manufacturers. This is not a safety assessment.
      </p>
    </Modal>
  )
}
