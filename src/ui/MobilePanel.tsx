import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { tripUse } from '../cell/battery.ts'
import { DOCK, aimOf } from '../cell/dock.ts'
import { CORRIDOR, CORRIDOR_MUTED, DRIVE } from '../cell/drive.ts'
import type { Item } from '../cell/items.ts'
import { kg } from '../cell/load.ts'
import { MAX_WAIT, checkTop, linkMoves, mirOf, nodesOf, stopWords } from '../cell/route.ts'
import type { Point, Stop, StopKind } from '../cell/route.ts'
import { mirSpecs } from '../robots/catalog.ts'
import { nameOf, useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { usePlay } from '../state/play.ts'
import { Docking } from './Docking.tsx'
import { NumberField } from './NumberField.tsx'
import { Trouble } from './TeachPanel.tsx'

/** The path of the mobile robot: its points, what happens there, and what it carries. */
export function MobilePanel() {
  const { items, route, picking, set, add } = useCell()
  const mir = mirOf(items)
  if (!mir) {
    return (
      <>
        <p className="blurb">A mobile robot drives over the floor by itself and carries parts on its back. This app has the MiR250.</p>
        <button
          className="button button-main fit-open"
          onClick={() => {
            add('mir')
            useCell.getState().openPath()
          }}
        >
          Add a MiR250
        </button>
      </>
    )
  }
  const drawing = picking === 'path'
  const nodes = nodesOf(mir, route ?? { points: [] })
  const some = nodes.length > 1
  const draw = () => {
    usePlay.getState().reset()
    set({ picking: drawing ? null : 'path', point: null })
    // The first points need a view of the free floor.
    if (!some && !drawing) useStudio.getState().resetView()
  }
  return (
    <>
      {!some && <p className="blurb">Click on the floor to draw where the MiR250 drives. The path starts where it stands. Then choose at which points it stops.</p>}
      <Trouble />
      {some && (
        <ol className="moves">
          {nodes.map((n, i) => (
            <PointRow key={n.id} node={n} index={i} />
          ))}
        </ol>
      )}
      <div className="teach-add">
        <button className={`button${some ? '' : ' button-main'}`} aria-pressed={drawing} onClick={draw}>
          {drawing ? 'Finish the path' : some ? 'Add more points' : 'Draw the path'}
        </button>
        {some && !drawing && (
          <button className="button" onClick={() => useCell.getState().setRoute({ points: [] })}>
            Delete path
          </button>
        )}
      </div>
      {some && !drawing && <p className="note-small mobile-hint">Drag a point in the view to move it. Drag a small dot between two points to add one.</p>}
      {some && <TopLoad />}
      {some && <Method />}
      <p className="note-small mobile-safe">This is not a safety assessment. People are not simulated, and neither are the scanners that make the real robot slow down or stop.</p>
    </>
  )
}

const kindsOf: (StopKind | null)[] = [null, 'load', 'unload', 'wait']
const short = { load: 'Load', unload: 'Unload', wait: 'Wait' }

function PointRow({ node, index }: { node: Point; index: number }) {
  const { items, job, route, point, set, setStop, setMoves, removePoint, movePoint } = useCell()
  const trip = usePlay((s) => (s.outdated ? undefined : s.plan?.mir))
  const failed = usePlay((s) => !s.outdated && s.failure?.cause === 'drive' && s.failure.after === index)
  const row = useRef<HTMLLIElement>(null)
  const open = point === node.id
  useEffect(() => {
    if (open) row.current?.scrollIntoView({ block: 'nearest' })
  }, [open])
  const links = linkMoves(items, job.moves, route ?? { points: [] })
  const here = links.filter((l) => l.at === index).length
  const { stop } = node
  const stands = trip?.stretches.filter((s) => !s.poses && s.node === index).reduce((sum, s) => sum + s.seconds, 0) ?? 0
  const choose = (kind: StopKind | null) => {
    const next: Stop | undefined = kind ? { kind, seconds: stop?.seconds ?? 5, ...(kind !== 'wait' && (stop?.marker ?? (!stop || stop.kind === 'wait')) && { marker: true }) } : undefined
    setStop(node.id, next)
  }
  const note = !stop ? 'Drives on' : here ? `${stopWords[stop.kind].label}, ${here} ${here === 1 ? 'part' : 'parts'}` : stopWords[stop.kind].label
  return (
    <li className="move" ref={row} data-failed={failed} data-open={open}>
      <div className="move-head">
        <button className="move-title" aria-expanded={open} onClick={() => set({ point: open ? null : node.id })}>
          <i data-stop={stop?.kind}>{index === 0 ? '' : index}</i>
          <span>
            <strong>{index === 0 ? 'Start' : `Point ${index}`}:</strong> {index === 0 && !stop ? 'where it stands' : note.toLowerCase()}
          </span>
          <em>{stands > 0.05 ? `${stands.toFixed(1)} s` : ''}</em>
        </button>
        {index > 0 && (
          <span className="move-tools">
            <button aria-label={`Delete point ${index}`} title="Delete" onClick={() => removePoint(node.id)}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </span>
        )}
      </div>
      {open && (
        <div className="move-body">
          <div className="segmented stop-kinds" role="group" aria-label="What happens here">
            {kindsOf.map((kind) => (
              <button key={kind ?? 'on'} aria-pressed={(stop?.kind ?? null) === kind} onClick={() => choose(kind)}>
                {kind ? short[kind] : 'Drive on'}
              </button>
            ))}
          </div>
          {stop && (
            <>
              {job.moves.length > 0 && (
                <fieldset className="stop-moves">
                  <legend>Arm tasks at this station</legend>
                  {job.moves.map((m, i) => {
                    const mine = links[i].at === index
                    // A part that goes on or off the robot always needs a station: tick it at another one to move it.
                    const fixed = mine && links[i].uses !== null
                    return (
                      <label key={i} title={fixed ? 'To change this, tick it at another station.' : undefined}>
                        <input
                          type="checkbox"
                          checked={mine}
                          disabled={fixed}
                          onChange={() => setMoves(job.moves.map((o, k) => (k !== i ? o : mine ? { ...o, at: undefined } : { ...o, at: node.id })))}
                        />
                        <span>
                          {nameOf(m.part)} to {nameOf(m.to)}
                        </span>
                      </label>
                    )
                  })}
                </fieldset>
              )}
              {stop.kind !== 'wait' && <Docking node={node} part={widest(items, job.moves.filter((_, i) => links[i].at === index).map((m) => m.part))} />}
              {here > 0 && stop.kind !== 'wait' ? (
                <p className="note-small">The arm starts when the MiR250 has arrived. The MiR250 leaves when the arm is done.</p>
              ) : (
                <>
                  <div className="move-fields">
                    <NumberField label="Seconds" name="Seconds to stand here" value={stop.seconds} step={1} min={0} max={MAX_WAIT} digits={1} onChange={(seconds) => setStop(node.id, { ...stop, seconds })} />
                  </div>
                  {stop.kind !== 'wait' && (
                    <p className="note-small">No arm works here, so the MiR250 stands for this time. {stop.kind === 'load' ? 'Loading' : 'Unloading'} by hand is not shown.</p>
                  )}
                </>
              )}
            </>
          )}
          {index === 0 ? (
            <p className="note-small">Move the MiR250 itself to change where the path starts.</p>
          ) : (
            <div className="move-fields">
              <NumberField label="X" name="X position in millimetres" value={node.x * 1000} digits={0} onChange={(v) => movePoint(node.id, v / 1000, node.y, 0)} />
              <NumberField label="Y" name="Y position in millimetres" value={node.y * 1000} digits={0} onChange={(v) => movePoint(node.id, node.x, v / 1000, 0)} />
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/** Of some parts, the one that leaves the fingers the least room. */
const widest = (items: readonly Item[], ids: string[]): Item | null => {
  const { hand } = useStudio.getState()
  return items.filter((i) => ids.includes(i.id)).sort((a, b) => aimOf(a, true, hand).room - aimOf(b, true, hand).room)[0] ?? null
}

/** What one round takes out of the battery. */
function BatteryNote({ load }: { load: number }) {
  const trip = usePlay((s) => (s.outdated ? undefined : s.plan?.mir))
  if (!trip) return null
  const sum = (moves: boolean) => trip.stretches.reduce((t, s) => t + (Boolean(s.poses) === moves ? s.seconds : 0), 0)
  const use = tripUse(sum(true), sum(false), load)
  if (use <= 0) return null
  return (
    <p className="note-small mobile-tight">
      Battery: this trip uses about {(use * 100).toFixed(use < 0.001 ? 2 : 1)}% of a full battery. It lasts{' '}
      <a href={mirSpecs.runFull.source} target="_blank" rel="noreferrer">
        up to {mirSpecs.runFull.value} h
      </a>{' '}
      of driving with full payload. How it charges is part of "Production".
    </p>
  )
}

/** The heaviest load of the whole trip against the official payload. */
function TopLoad() {
  const items = useCell((s) => s.items)
  const plan = usePlay((s) => (s.outdated ? null : s.plan))
  const worlds = plan?.mir ? plan.worlds : [items]
  const most = worlds.map((w) => checkTop(w, mirOf(w)!)).sort((a, b) => b.load - a.load)[0]
  const share = most.load / most.payload
  const level = share > 1 ? 'red' : share > 0.8 ? 'amber' : 'green'
  const full = Math.max(most.payload * 1.12, most.load)
  const style = { '--part': `${(most.load / full) * 100}%`, '--limit': `${(most.payload / full) * 100}%` } as CSSProperties
  const { tight } = plan?.mir ?? {}
  return (
    <>
      <div className={`payload payload-${level} mobile-load`} style={style}>
        <div className="load-head">
          <h3>Most on top</h3>
          <span>
            {kg(most.load)} of {kg(most.payload)}
          </span>
        </div>
        <div className="payload-bar" role="meter" aria-label="Load on the MiR250 against its payload" aria-valuemin={0} aria-valuemax={most.payload} aria-valuenow={Math.min(most.load, most.payload)}>
          <span className="payload-part" />
          <i className="payload-limit" />
        </div>
      </div>
      <BatteryNote load={most.load} />
      {tight && tight.gap < CORRIDOR && (
        <p className="note-small mobile-tight">
          Tightest spot: {Math.max(0, Math.round(tight.gap * 1000))} mm from {nameOf(tight.id)}. MiR asks for a{' '}
          <a href={mirSpecs.corridor.source} target="_blank" rel="noreferrer">
            corridor of {mirSpecs.corridor.value} mm
          </a>
          , which is {Math.round(CORRIDOR * 1000)} mm on each side. {tight.gap < CORRIDOR_MUTED ? 'This is too narrow even for' : 'This is only allowed with'} the
          smallest footprint setting and muted protective fields, where {mirSpecs.corridorMuted.value} mm are enough.
        </p>
      )}
    </>
  )
}

function Method() {
  return (
    <details className="method">
      <summary>How it drives</summary>
      <ul>
        <li>
          Top speed {mirSpecs.speed.value} m/s and payload {mirSpecs.payload.value} kg come from{' '}
          <a href={mirSpecs.speed.source} target="_blank" rel="noreferrer">
            Mobile Industrial Robots
          </a>
          . The top is 800 × 580 mm.
        </li>
        <li>
          Assumed, because that page does not say: it speeds up and slows down with {DRIVE.accel} m/s², takes curves with up to {DRIVE.sideways} m/s²
          sideways, and turns with up to {DRIVE.spin} rad/s, about {Math.round((DRIVE.spin * 180) / Math.PI)}° per second.
        </li>
        <li>It has two driven wheels in the middle. At a corner it drives a curve when there is room. Otherwise, and at stations, it stops and turns on the spot.</li>
        <li>The path is checked with everything on top, against objects, the fence and the arm. The app keeps {DRIVE.clear * 1000} mm of room.</li>
        <li>Not checked: tipping, sliding parts, uneven floors, and the few millimetres or centimetres by which the real robot stops beside its point.</li>
        <li>
          At a VL-marker it drives the last {DOCK.length} m with {DOCK.speed} m/s. That speed, and the size of the marker, are assumed.
        </li>
      </ul>
    </details>
  )
}
