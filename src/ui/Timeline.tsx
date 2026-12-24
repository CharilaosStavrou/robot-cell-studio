import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { itemName } from '../cell/items.ts'
import { stepWords } from '../cell/job.ts'
import type { Plan } from '../cell/planner.ts'
import { useCell } from '../state/cell.ts'
import { SPEEDS, shownFrame, usePlay } from '../state/play.ts'

const nameOf = (plan: Plan, move: number) => {
  const item = plan.worlds[0].find((i) => i.id === plan.loads[move]?.id)
  return item ? itemName(item) : ''
}

/** Plays the task: every step in its real length, from the first approach to the return. */
export function Timeline() {
  const { plan, outdated, planning, done, failure, mode, speed, play, pause, reset, setSpeed } = usePlay()
  const step = usePlay((s) => shownFrame(s)?.step ?? null)
  const count = useCell((s) => s.job.moves.length)
  const picking = useCell((s) => s.picking)
  const ready = plan !== null && !outdated
  const now = ready && step !== null ? plan.steps[step] : null
  let [title, text] = ['Teach the first part', 'Click a box, then click where it goes.']
  if (now) {
    title = now.kind === 'return' ? 'Return' : `${stepWords[now.kind].label}: ${nameOf(plan!, now.move)}`
    text = now.note ?? stepWords[now.kind].text
  } else if (planning && count) {
    title = plan ? 'Outdated, planning again' : 'Planning'
    text = `Working out the movements and checking them for collisions: ${done} of ${count} ${count === 1 ? 'part' : 'parts'} done.`
  } else if (failure && count) {
    ;[title, text] = ['This does not work yet', failure.why]
  } else if (ready) {
    title = 'Ready to play'
    text = 'Every movement is planned. No collision was found with the simplified shapes.'
  } else if (picking) title = picking === 'job-spot' ? 'Now click where it goes' : title
  return (
    <section className="timeline" aria-label="Timeline" data-state={planning && count ? 'busy' : failure && count ? 'failed' : ready ? 'ready' : 'empty'}>
      <div className="tl-top">
        <div className="tl-buttons">
          <button className="button button-main tl-play" disabled={!ready} onClick={mode === 'playing' ? pause : play}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d={mode === 'playing' ? 'M3.5 2h3v12h-3zM9.5 2h3v12h-3z' : 'M4 1.8L13.5 8L4 14.2z'} fill="currentColor" />
            </svg>
            {mode === 'playing' ? 'Pause' : 'Play'}
          </button>
          <button className="button" disabled={mode === 'off'} onClick={reset} title="Puts the arm and every part back">
            Reset
          </button>
        </div>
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
          <strong>
            {ready && mode !== 'off' && <Clock />}
            {ready ? `${plan.seconds.toFixed(1)} s` : '–'}
          </strong>
          <span>Cycle time, estimate</span>
        </div>
      </div>
      {plan && count > 0 ? (
        <Track plan={plan} off={outdated} />
      ) : (
        <div className="tl-track tl-empty">{planning && count > 0 && <span style={{ width: `${((done + 0.4) / count) * 100}%` }} />}</div>
      )}
    </section>
  )
}

function Clock() {
  const time = usePlay((s) => s.time)
  return <i>{time.toFixed(1)} / </i>
}

function Track({ plan, off }: { plan: Plan; off: boolean }) {
  const { seek } = usePlay()
  const time = usePlay((s) => s.time)
  const step = usePlay((s) => shownFrame(s)?.step ?? -1)
  const root = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => root.current && setWidth(root.current.clientWidth))
    watch.observe(root.current!)
    return () => watch.disconnect()
  }, [])
  const at = (e: PointerEvent) => {
    const r = root.current!.getBoundingClientRect()
    seek(((e.clientX - r.left) / r.width) * plan.seconds)
  }
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -0.1, ArrowRight: 0.1, PageDown: -1, PageUp: 1, Home: -Infinity, End: Infinity }[e.key]
    if (by === undefined) return
    e.preventDefault()
    seek(time + by * (e.shiftKey ? 10 : 1))
  }
  const px = (s: number) => (s / plan.seconds) * width
  const groups = plan.steps.reduce<{ move: number; start: number; seconds: number }[]>((all, s) => {
    const last = all.at(-1)
    if (last?.move === s.move) last.seconds += s.seconds
    else all.push({ move: s.move, start: s.start, seconds: s.seconds })
    return all
  }, [])
  const share = (s: number) => `${(s / plan.seconds) * 100}%`
  const label = plan.steps[step] ? stepWords[plan.steps[step].kind].label : 'Start'
  return (
    <div
      ref={root}
      className="tl-track"
      data-off={off}
      role="slider"
      tabIndex={off ? -1 : 0}
      aria-disabled={off}
      aria-label="Time in the task"
      aria-valuemin={0}
      aria-valuemax={Math.round(plan.seconds * 10) / 10}
      aria-valuenow={Math.round(time * 10) / 10}
      aria-valuetext={`${label}, ${time.toFixed(1)} of ${plan.seconds.toFixed(1)} seconds`}
      onKeyDown={key}
      onPointerDown={(e) => {
        if (e.button !== 0 || off) return
        e.currentTarget.setPointerCapture(e.pointerId)
        usePlay.getState().pause()
        at(e)
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && at(e)}
    >
      {groups.map((g) => (
        <span key={g.start} className="tl-part" style={{ left: share(g.start), width: share(g.seconds) }}>
          {g.move === plan.loads.length ? '' : px(g.seconds) > 60 ? nameOf(plan, g.move) : px(g.seconds) > 18 ? g.move + 1 : ''}
        </span>
      ))}
      {plan.steps.map((s, i) => (
        <span
          key={i}
          className="tl-step"
          data-kind={s.kind}
          data-now={i === step}
          title={`${stepWords[s.kind].label}, ${s.seconds.toFixed(1)} s`}
          style={{ left: share(s.start), width: share(s.seconds) }}
        >
          {px(s.seconds) > stepWords[s.kind].label.length * 7.4 + 10 ? stepWords[s.kind].label : ''}
        </span>
      ))}
      <span className="tl-head" style={{ transform: `translateX(${px(time)}px)` }} />
    </div>
  )
}
