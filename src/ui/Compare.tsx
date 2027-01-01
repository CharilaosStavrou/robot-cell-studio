import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import './compare.css'
import { isWalker } from '../cell/sides.ts'
import type { Side } from '../cell/compare.ts'
import type { Doer } from '../cell/sides.ts'
import { STAND_RADIUS } from '../cell/check.ts'
import { HUMANOIDS, humanoidOf } from '../cell/items.ts'
import { kg } from '../cell/load.ts'
import { clock } from '../cell/lineWords.ts'
import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import { humanoidCatalog } from '../robots/humanoidCatalog.ts'
import { useCell } from '../state/cell.ts'
import { isSide, keyFor, mixedOf, useCompare } from '../state/compare.ts'
import { useStudio } from '../state/store.ts'
import { ComparePair, lengthOf } from '../scene/ComparePair.tsx'
import { NotIn, OeeSides, Rise, Splits, VerdictText, useView } from './CompareLine.tsx'
import type { View } from './CompareLine.tsx'
import { CostPart, useCost } from './Cost.tsx'
import { nameOf } from '../cell/names.ts'
import { SHIFTS, breaks } from '../cell/faults.ts'
import { span } from './WalkerLine.tsx'

type Row = { label: string; value: (v: View) => string; note?: (v: View) => string; score: (v: View) => number | null }
const margin: Row = {
  label: 'Load margin',
  value: ({ side: s }) => (s.load === null || s.payload === null ? 'not verified' : s.payload >= s.load ? kg(s.payload - s.load) : `${kg(s.load - s.payload)} too much`),
  note: ({ side: s }) => (s.load === null || s.payload === null ? '' : `${kg(s.load)} of ${kg(s.payload)} used${isWalker(s.robot) ? '' : ', with the gripper'}`),
  score: () => null,
}
const size = (v: number) => `${Math.round(v * 1000)} mm`
const none = () => null
const over = (v: View) => (v.broken ? `average of ${SHIFTS} shifts` : 'over the whole shift')
/** Next to a humanoid. Nothing is marked as better here: what the numbers mean for a cell is for its owner to say. */
const lineRows = (broken: boolean): Row[] => [
  { label: 'Boxes per hour', value: ({ split }) => (split ? ((split.boxes * 3600) / split.seconds).toFixed(1) : '–'), note: (v) => (v.split ? `${over(v)}${isWalker(v.side.robot) ? ', with its battery stops' : ''}` : ''), score: none },
  { label: 'Seconds per box', value: ({ split }) => (split?.boxes ? `${(split.seconds / split.boxes).toFixed(1)} s` : '–'), note: (v) => (v.split ? 'with all waiting' : ''), score: none },
  ...(broken ? [{ label: 'Lost to breakdowns', value: ({ times }: View) => (times ? span(times.lost.down) : '–'), note: (v: View) => (v.times ? 'in a shift, on average' : ''), score: none }] : []),
  {
    label: 'Lost to the battery',
    value: ({ side, times }) => (!times ? '–' : isWalker(side.robot) ? span(times.lost.battery) : 'nothing'),
    note: ({ side, times, stops, w }) => {
      const stopped = w?.result.duty?.stopped ?? null
      const n = Number((stops ?? 0).toFixed(1))
      return !times ? '' : !isWalker(side.robot) ? 'it runs on a cable' : stopped !== null ? `it stops for good after ${span(stopped)}` : `${n} ${n === 1 ? 'stop' : 'stops'}`
    },
    score: none,
  },
  margin,
  { label: 'Floor it covers', value: ({ side: s }) => (s.area === null ? '–' : `${s.area.toFixed(1)} m²`), note: ({ side: s }) => (s.area === null ? '' : 'body and box, seen from above, over the whole job'), score: none },
  {
    label: 'Fixed on the floor',
    value: ({ side: s }) => (isWalker(s.robot) ? 'No stand' : 'Its stand'),
    note: ({ side: s }) => { const b = s.cell.items.find((i) => i.kind === 'battery'); return isWalker(s.robot) ? (b ? `but a battery station, ${size(b.size[0])} × ${size(b.size[1])}` : 'and no battery station') : `${size(STAND_RADIUS * 2)} across, at one fixed place` },
    score: none,
  },
]
/** With breakdowns the numbers of a line are averages. A taught task has none. */
const each = ({ side, broken, split }: View) => (broken ? (split?.boxes ? split.seconds / split.boxes : null) : side.cycle)
const hourly = ({ side, broken, split }: View) => (broken ? split && (split.boxes * 3600) / split.seconds : side.perHour)
/** A higher score is better, and gets the mark. */
const rows: Row[] = [
  { label: 'Cycle time', value: (v) => (each(v) ? `${each(v)!.toFixed(1)} s` : '–'), note: (v) => (each(v) ? `per part${v.broken ? `, ${over(v)}` : ''}` : ''), score: (v) => (each(v) ? -each(v)! : null) },
  { label: 'Parts per hour', value: (v) => (hourly(v) ? hourly(v)!.toFixed(hourly(v)! < 100 ? 1 : 0) : '–'), score: hourly },
  {
    label: 'Payload margin',
    value: margin.value,
    note: ({ side: s }) => (s.load === null || s.payload === null ? '' : `${kg(s.load)} of ${kg(s.payload)} used`),
    score: ({ side: s }) => (s.load === null || s.payload === null ? null : s.payload - s.load),
  },
  { label: 'Reach margin', value: ({ side: s }) => (s.reach === null ? '–' : s.reach >= 1500 ? 'over 1500 mm' : `${s.reach} mm`), note: ({ side: s }) => (s.reach === null ? '' : 'at the farthest place'), score: ({ side: s }) => s.reach },
]

export default function Compare() {
  // Not the time: it changes with every picture while it plays.
  const { cell, job, pair, sides, faults, choose, open, close } = useCompare(useShallow(({ cell, job, pair, sides, faults, choose, open, close }) => ({ cell, job, pair, sides, faults, choose, open, close })))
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
  const mixed = mixedOf(pair)
  const line = job === 'line'
  const both = pair.map((r) => sides[keyFor(r, mixed)]).map((s) => (isSide(s) ? s : null)) as [Side | null, Side | null]
  // Two sides, always in this order.
  const views: [View | null, View | null] = [useView(both[0]), useView(both[1])]
  const cost = useCost(views)
  const list = mixed ? lineRows(breaks(faults)) : rows
  const best = (row: Row) => {
    // An arm that cannot do the job is not better at anything.
    const [x, y] = views.map((v) => v && !v.side.why && row.score(v))
    if (typeof x !== 'number' || typeof y !== 'number' || Math.abs(x - y) < 1e-3 * Math.max(Math.abs(x), 1)) return null
    return x > y ? 0 : 1
  }
  const leave = () => setStudio({ dialog: null })
  const one = pair.filter(isWalker).length === 1
  return (
    <dialog ref={ref} className="compare-screen" aria-label="Compare robots" onCancel={leave}>
      <header>
        <h2>{one ? 'Humanoid or arm?' : 'Compare robots'}</h2>
        <p>{mixed ? 'The same boxes, from the same place to the same places.' : line ? 'The same production line, with two arms.' : 'The same task, with two arms.'}</p>
        <button className="button" onClick={leave}>
          Close
        </button>
      </header>
      {!cell || !job ? (
        <div className="compare-none">
          <h3>There is no task to compare yet</h3>
          <p>Teach the arm a task or set up production first, or open an example. Then the same work is planned for two robots.</p>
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
          {line && <VerdictText views={views} pair={pair} />}
          <ComparePair />
          <Clock sides={both} />
          {line && <Splits views={views} />}
          <table>
            <thead>
              <tr>
                <td />
                {pair.map((r, i) => (
                  <th key={i} scope="col">
                    <select aria-label={i ? 'Second robot' : 'First robot'} value={r} onChange={(e) => choose(i as 0 | 1, e.target.value as Doer)}>
                      {robotIds.map((id) => (
                        <option key={id} value={id}>
                          {catalog[id].name}
                        </option>
                      ))}
                      {HUMANOIDS.map((id) => (
                        <option key={id} value={id} disabled={!line}>
                          {humanoidCatalog[id].name}
                          {line ? '' : ' (only in production)'}
                        </option>
                      ))}
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {views.map((v, i) => (
                    <td key={i} data-best={best(row) === i}>
                      {v ? (
                        <>
                          <strong>{row.value(v)}</strong>
                          {row.note && <small>{row.note(v)}</small>}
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
                    {r === cell.robot.model || humanoidOf(cell.items)?.kind === r ? (
                      <span>In your cell now</span>
                    ) : isWalker(r) ? (
                      <span>Only in this comparison</span>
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
          {line && <OeeSides views={views} />}
          {line && mixed && <CostPart views={views} pair={pair} all={cost} />}
          {line && (
            <div className="compare-more">
              <Rise views={views} />
              <NotIn pair={pair} cost={mixed && cost.full} />
            </div>
          )}
          {mixed ? (
            <p className="note-small">
              Floor: the floor is divided into squares of 50 mm, and a square counts when a part of the robot or its box was above it at some moment. That is the same measure for both. The stand of an arm and the ways of a humanoid to its battery station count, the station itself does not. Load margin is what the maker allows minus the box, and for an arm minus the gripper. Here both put the boxes on places with room for hands between them. An arm alone may put them closer together, so its number under "Production" can be another one.
            </p>
          ) : (
            <p className="note-small">
              Times are estimates from planned movements at the rated joint speeds. Payload margin is what the maker allows minus gripper and heaviest part. Reach margin is how much farther from
              the arm the farthest place of the task could be, tried with the real joint limits. Prices are not compared, and this is not a safety assessment.
              {!line && ' Apollo and the G1 can be compared with an arm in production: set it up under "Teach a task".'}
            </p>
          )}
        </>
      )}
    </dialog>
  )
}

const SPEEDS = { task: [0.5, 1, 2, 4], line: [1, 4, 16], shift: [1, 4, 16, 60] }
function Clock({ sides }: { sides: (Side | null)[] }) {
  const { time, playing, speed, job, pair } = useCompare()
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
        {SPEEDS[mixedOf(pair) ? 'shift' : (job ?? 'task')].map((s) => (
          <button key={s} aria-pressed={speed === s} onClick={() => useCompare.setState({ speed: s })}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  )
}
