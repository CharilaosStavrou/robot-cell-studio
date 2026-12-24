import { useEffect, useRef } from 'react'
import type { Side } from '../cell/compare.ts'
import { kg } from '../cell/load.ts'
import { clock } from '../cell/lineWords.ts'
import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { useCompare } from '../state/compare.ts'
import { useStudio } from '../state/store.ts'
import { ComparePair, lengthOf } from '../scene/ComparePair.tsx'

const nameOf = (r: RobotId) => catalog[r].short ?? catalog[r].name
type Row = { label: string; value: (s: Side) => string; note?: (s: Side) => string; score: (s: Side) => number | null }
/** A higher score is better, and gets the mark. */
const rows: Row[] = [
  { label: 'Cycle time', value: (s) => (s.cycle ? `${s.cycle.toFixed(1)} s` : '–'), note: (s) => (s.cycle ? 'per part' : ''), score: (s) => (s.cycle ? -s.cycle : null) },
  { label: 'Parts per hour', value: (s) => (s.perHour ? s.perHour.toFixed(s.perHour < 100 ? 1 : 0) : '–'), score: (s) => s.perHour },
  {
    label: 'Payload margin',
    value: (s) => (s.load === null || s.payload === null ? 'not verified' : s.payload >= s.load ? kg(s.payload - s.load) : `${kg(s.load - s.payload)} too much`),
    note: (s) => (s.load === null || s.payload === null ? '' : `${kg(s.load)} of ${kg(s.payload)} used`),
    score: (s) => (s.load === null || s.payload === null ? null : s.payload - s.load),
  },
  { label: 'Reach margin', value: (s) => (s.reach === null ? '–' : s.reach >= 1500 ? 'over 1500 mm' : `${s.reach} mm`), note: (s) => (s.reach === null ? '' : 'at the farthest place'), score: (s) => s.reach },
]

export default function Compare() {
  const { cell, job, pair, sides, choose, open, close } = useCompare()
  const ref = useRef<HTMLDialogElement>(null)
  const setStudio = useStudio((s) => s.set)
  useEffect(() => {
    open()
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => {
      dialog.close()
      close()
    }
  }, [open, close])
  const [a, b] = pair.map((r) => sides[r])
  const both = [a, b].map((s) => (s && s !== 'failed' ? s : null))
  const best = (row: Row) => {
    // An arm that cannot do the job is not better at anything.
    const [x, y] = both.map((s) => s && !s.why && row.score(s))
    if (typeof x !== 'number' || typeof y !== 'number' || Math.abs(x - y) < 1e-3 * Math.max(Math.abs(x), 1)) return null
    return x > y ? 0 : 1
  }
  const leave = () => setStudio({ dialog: null })
  return (
    <dialog ref={ref} className="compare-screen" aria-label="Compare robots" onCancel={leave}>
      <header>
        <h2>Compare robots</h2>
        <p>{job === 'line' ? 'The same production line, with two arms.' : 'The same task, with two arms.'}</p>
        <button className="button" onClick={leave}>
          Close
        </button>
      </header>
      {!cell || !job ? (
        <div className="compare-none">
          <h3>There is no task to compare yet</h3>
          <p>Teach the arm a task or set up production first, or open an example. Then the same work is planned for two arms.</p>
          <span>
            <button
              className="button button-main"
              onClick={() => {
                leave()
                useCell.getState().openTeach()
              }}
            >
              Teach a task
            </button>
            <button className="button" onClick={() => setStudio({ dialog: 'start' })}>
              Open an example
            </button>
          </span>
        </div>
      ) : (
        <>
          <ComparePair />
          <Clock sides={both} />
          <table>
            <thead>
              <tr>
                <td />
                {pair.map((r, i) => (
                  <th key={i} scope="col">
                    <select aria-label={i ? 'Second arm' : 'First arm'} value={r} onChange={(e) => choose(i as 0 | 1, e.target.value as RobotId)}>
                      {robotIds.map((id) => (
                        <option key={id} value={id}>
                          {catalog[id].name}
                        </option>
                      ))}
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {both.map((s, i) => (
                    <td key={i} data-best={best(row) === i}>
                      {s ? (
                        <>
                          <strong>{row.value(s)}</strong>
                          {row.note && <small>{row.note(s)}</small>}
                          {best(row) === i && <em>better</em>}
                        </>
                      ) : (
                        <strong>–</strong>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="compare-use">
                <td />
                {pair.map((r, i) => (
                  <td key={i}>
                    {r === cell.robot.model ? (
                      <span>In your cell now</span>
                    ) : (
                      <button
                        className="button"
                        onClick={() => {
                          leave()
                          void useStudio.getState().selectRobot(r)
                        }}
                      >
                        Use the {nameOf(r)}
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="note-small">
            Times are estimates from planned movements at the rated joint speeds. Payload margin is what the maker allows minus gripper and heaviest part. Reach margin is how much farther from
            the arm the farthest place of the task could be, tried with the real joint limits. Prices are not compared, and this is not a safety assessment.
          </p>
        </>
      )}
    </dialog>
  )
}

const SPEEDS = { task: [0.5, 1, 2, 4], line: [1, 4, 16] }
function Clock({ sides }: { sides: (Side | null)[] }) {
  const { time, playing, speed, job } = useCompare()
  const length = lengthOf(sides)
  const ready = length > 0
  const shown = Math.min(time, length)
  return (
    <div className="compare-clock">
      <button className="button button-main tl-play" disabled={!ready} onClick={() => useCompare.setState({ playing: !playing, ...(time >= length && { time: 0 }) })}>
        {playing && ready ? 'Pause' : 'Play'}
      </button>
      <input
        type="range"
        className="slider"
        aria-label="Time"
        min={0}
        max={length || 1}
        step={0.05}
        value={shown}
        disabled={!ready}
        style={{ '--zero': -1, '--from': 0, '--to': ready ? shown / length : 0 } as React.CSSProperties}
        onChange={(e) => useCompare.setState({ time: Number(e.target.value), playing: false })}
      />
      <span className="compare-time">{job === 'line' ? clock(shown) : `${shown.toFixed(1)} s`}</span>
      <div className="segmented" role="group" aria-label="Speed">
        {SPEEDS[job ?? 'task'].map((s) => (
          <button key={s} aria-pressed={speed === s} onClick={() => useCompare.setState({ speed: s })}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  )
}
