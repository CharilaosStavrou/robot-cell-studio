import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { SHIFTS, breaks } from '../cell/faults.ts'
import { lastBefore } from '../cell/lineFrame.ts'
import { clock, nowText } from '../cell/lineWords.ts'
import type { Run, Span, Why } from '../cell/production.ts'
import { catalog } from '../robots/catalog.ts'
import { useCell } from '../state/cell.ts'
import { lineNow, useLine } from '../state/line.ts'
import { usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { humanoidOf, itemName } from '../cell/items.ts'
import { repairsOf } from './Breakdowns.tsx'
import { Buttons, useTimelineHeight } from './Timeline.tsx'
import './line.css'

const SPEEDS = [1, 4, 16, 60]
const words: Partial<Record<Why, string>> = {
  act: 'Moves', run: 'Cutting', part: 'No part', door: 'Door', machine: 'Waits', place: 'No place', pallet: 'Pallet', mobile: 'MiR250', crossing: 'MiR250',
  closing: 'Door', opening: 'Door', unload: 'Finished part', drive: 'Drives', served: 'With the arm', cell: 'Stands', arm: 'Arm in the way', outside: 'Outside', charging: 'Charging', broken: 'Repair',
  come: 'Walks', toStation: 'To the station', fromStation: 'Back', spare: 'No spare', swap: 'Swap', empty: 'Battery low',
}

/** The timeline of a production run: the whole shift as one bar, and the next few cycles close up. */
export default function LineTimeline() {
  const { result, run, outdated, working, progress, failure, stopped } = useLine()
  const line = useCell((s) => s.line)
  const robot = useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
  const me = useCell((s) => (s.line?.by ? humanoidOf(s.items) : undefined))
  const arm = me ? itemName(me) : robot
  const { speed, setSpeed, mode } = usePlay()
  // A few times a second is enough for words.
  usePlay((s) => (s.mode === 'off' ? -1 : Math.floor((s.time * 4) / Math.max(1, s.speed))))
  const box = useTimelineHeight()
  const ready = result !== null && run !== null && !outdated
  const frame = ready ? lineNow() : null
  let [title, text] = ['Set up production', 'Then the cell can work through a whole shift.']
  if (frame) [title, text] = nowText(frame, result!.line, arm)
  else if (line && failure && !outdated) [title, text] = ['This does not work yet', failure.why]
  else if (line && stopped) [title, text] = ['Planning stopped', 'Change something in the cell or in the setup, or plan it again as it is.']
  else if (line && !ready) {
    title = result ? 'Outdated, working it out again' : 'Working it out'
    text = `Planning every ${me ? 'walk' : 'movement'} and checking it for collisions${progress && !progress.after ? `: ${Math.floor(progress.done)} of ${progress.of}` : ''}.`
  } else if (ready) {
    const { faults, hours } = result.line
    const made = `${result.outcome.parts} ${me ? 'boxes' : 'parts'} in ${hours} h`
    title = 'Ready to play'
    text = breaks(faults) ? `This is shift ${faults.shift} of ${SHIFTS}: ${made}. Red marks are breakdowns.` : `${made}. Drag the bar to look at any moment. Breakdowns can be set in the panel. People are not simulated.`
  }
  const share = progress && !progress.after ? progress.done / progress.of : 0.03
  return (
    <section ref={box} className="timeline timeline-line" aria-label="Timeline of the production run" data-state={!line ? 'empty' : failure && !outdated ? 'failed' : ready ? 'ready' : 'busy'}>
      <div className="tl-top">
        <Buttons ready={ready} />
        <div className="tl-now" aria-live={mode === 'playing' ? 'off' : 'polite'}>
          <strong>{title}</strong>
          <p>{text}</p>
        </div>
        <div className="segmented tl-speed" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <div className="tl-cycle">
          <strong>{ready ? (frame ? `${frame.parts} of ${result.outcome.parts}` : result.outcome.parts) : '–'}</strong>
          <span>{me ? 'Boxes put down, estimate' : 'Finished parts, estimate'}</span>
        </div>
      </div>
      {ready ? <Shift run={run} cycle={result.outcome.cycle ?? 60} arm={arm} /> : <div className="tl-track tl-empty">{working && line && <span style={{ width: `${share * 100}%` }} />}</div>}
    </section>
  )
}

function Shift({ run, cycle, arm }: { run: Run; cycle: number; arm: string }) {
  const time = usePlay((s) => s.time)
  const { seek, pause } = usePlay()
  const root = useRef<HTMLDivElement>(null)
  const near = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => near.current && setWidth(near.current.clientWidth))
    watch.observe(near.current!)
    return () => watch.disconnect()
  }, [])
  const end = run.seconds
  // About three cycles in view. The line of the present stands still once there is something behind it.
  const span = Math.min(end, Math.max(40, Math.min(600, cycle * 3)))
  const from = Math.min(end - span, Math.max(0, time - span * 0.3))
  const px = (t: number) => ((t - from) / span) * width
  const at = (e: PointerEvent) => {
    const r = root.current!.getBoundingClientRect()
    seek(((e.clientX - r.left) / r.width) * end)
  }
  const drag = useRef<{ x: number; time: number } | null>(null)
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageDown: -cycle, PageUp: cycle, Home: -Infinity, End: Infinity }[e.key]
    if (by === undefined) return
    e.preventDefault()
    seek(time + by * (e.shiftKey ? 10 : 1))
  }
  const rows: [string, Span[]][] = [
    [arm, run.arm],
    ...(run.machine.length ? [['CNC', run.machine] as [string, Span[]]] : []),
    ...(run.mobile.length ? [['MiR250', run.mobile] as [string, Span[]]] : []),
    ...(['from', 'to'] as const).flatMap((w) => (run.downs[w].length ? [[w === 'from' ? 'Conveyor in' : 'Conveyor out', beltSpans(run, w)] as [string, Span[]]] : [])),
  ]
  const broken = repairsOf(run)
  return (
    <div className="tl-shift">
      <span className="tl-clock">{clock(time)}</span>
      <div
        ref={root}
        className="tl-whole"
        role="slider"
        tabIndex={0}
        aria-label="Time in the shift"
        aria-valuemin={0}
        aria-valuemax={Math.round(end)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={`${clock(time)} of ${clock(end)}`}
        onKeyDown={key}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          pause()
          at(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && at(e)}
      >
        <i style={{ width: `${(time / end) * 100}%` }} />
        {broken.map((r) => (
          <s key={`${r.who} ${r.start}`} style={{ left: `${(r.start / end) * 100}%`, width: `${(Math.min(r.seconds, end - r.start) / end) * 100}%` }} />
        ))}
        <b style={{ left: `${(time / end) * 100}%` }} />
        <em>{clock(end)}</em>
      </div>
      <div className="tl-rownames">
        {rows.map(([name]) => (
          <strong key={name}>{name}</strong>
        ))}
      </div>
      <div
        ref={near}
        className="tl-close"
        aria-hidden
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          pause()
          drag.current = { x: e.clientX, time }
        }}
        onPointerMove={(e) => drag.current && seek(drag.current.time - ((e.clientX - drag.current.x) / width) * span)}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {rows.map(([name, spans]) => (
          <div key={name} className="tl-row">
            {visible(spans, from, from + span).map((s) => {
              const [a, b] = [Math.max(0, px(s.start)), Math.min(width, px(s.start + s.seconds))]
              const label = name.startsWith('Conveyor') && s.why === 'drive' ? 'Runs' : (words[s.why] ?? '')
              return (
                <span key={s.start} className="tl-step" data-state={s.state} data-now={!name.startsWith('Conveyor') && time >= s.start && time < s.start + s.seconds} style={{ left: a, width: b - a }}>
                  {b - a > label.length * 7.2 + 8 ? label : ''}
                </span>
              )
            })}
          </div>
        ))}
        <span className="tl-head" style={{ transform: `translateX(${px(time)}px)` }} />
      </div>
      <p className="tl-key" aria-hidden>
        <span data-state="working">Working</span>
        <span data-state="waiting">Waiting</span>
        <span data-state="blocked">Blocked</span>
        {run.mobile.length > 0 && <span data-state="away">Outside</span>}
        {run.stops.length > 0 && <span data-state="battery">Battery</span>}
        {broken.length > 0 && <span data-state="down">Broken down</span>}
      </p>
    </div>
  )
}
/** A conveyor runs all the time, but for its repairs. */
function beltSpans(run: Run, who: 'from' | 'to'): Span[] {
  const out: Span[] = []
  let at = 0
  for (const [a, b] of run.downs[who]) {
    out.push({ start: at, seconds: a - at, state: 'working', why: 'drive' }, { start: a, seconds: Math.min(b, run.seconds) - a, state: 'down', why: 'broken' })
    at = Math.min(b, run.seconds)
  }
  return [...out, { start: at, seconds: run.seconds - at, state: 'working', why: 'drive' }]
}
function visible(spans: Span[], a: number, b: number): Span[] {
  const first = Math.max(0, lastBefore(spans, a, (s) => s.start))
  const last = lastBefore(spans, b, (s) => s.start)
  return spans.slice(first, last + 1)
}
