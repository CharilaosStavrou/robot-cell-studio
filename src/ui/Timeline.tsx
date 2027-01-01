import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { itemName } from '../cell/items.ts'
import { wordsOf } from '../cell/job.ts'
import { stretchAt } from '../cell/planner.ts'
import type { Plan, Stretch } from '../cell/planner.ts'
import { linkMoves, pointName } from '../cell/route.ts'
import { jobAt, stageAt, stageWords } from '../cell/walker.ts'
import { kinds } from '../cell/items.ts'
import { catalog } from '../robots/catalog.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { hasWork } from '../cell/shift.ts'
import { SPEEDS, shownFrame, usePlay } from '../state/play.ts'

const nameOf = (plan: Plan, move: number) => {
  const item = plan.worlds[0].find((i) => i.id === plan.loads[move]?.id)
  return item ? itemName(item) : ''
}

const stretchWords: Record<Stretch['kind'], string> = { drive: 'Drives', turn: 'Turns', served: 'Loading', hand: 'By hand', wait: 'Waits' }
/** What a stretch is called: loading or unloading depends on the station. */
function stretchLabel({ kind, node }: Stretch): string {
  const { items, route, job } = useCell.getState()
  const stop = node === 0 ? route?.start : route?.points[node - 1]?.stop
  if (kind === 'hand') return stop?.kind === 'unload' ? 'Unloading' : 'Loading'
  if (kind !== 'served') return stretchWords[kind]
  return route && linkMoves(items, job.moves, route).some((l) => l.at === node && l.uses === 'load') ? 'Loading' : 'Unloading'
}
/** One sentence about the mobile robot at a moment. */
function mobileText(plan: Plan, time: number): string {
  const s = stretchAt(plan.mir!, time)
  if (time > s.start + s.seconds + 0.01) return 'The MiR250 has arrived.'
  if (s.kind === 'drive') return 'The MiR250 is driving.'
  if (s.kind === 'turn') return `The MiR250 turns on the spot at ${pointName(s.node)}.`
  if (s.kind === 'hand') return `The MiR250 stands at ${pointName(s.node)}. ${stretchLabel(s)} by hand is not shown.`
  return `The MiR250 stands at ${pointName(s.node)}${s.kind === 'wait' ? ' and waits' : ''}.`
}

/** What the humanoid does at a moment, in one line. */
function walkerTitle(plan: Plan, time: number): string {
  const { robot, jobs } = plan.walker!
  const { short, label } = kinds[robot]
  const job = jobs[jobAt(plan.walker!, time)]
  const stage = stageAt(plan.walker!, time)
  const name = short ?? label
  if (!stage) return `${name}: ${time > job.start + job.plan.seconds && job === jobs.at(-1) ? 'done' : 'waits'}`
  return `${name}: ${stageWords[stage].label}${job.plan.box ? `, ${nameOf(plan, job.move)}` : ''}`
}

/** Play, or pause, and reset. */
export function Buttons({ ready }: { ready: boolean }) {
  const { mode, play, pause, reset } = usePlay()
  return (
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
  )
}

/** Messages stand above the timeline on a phone, so they need to know how high it is. */
export function useTimelineHeight() {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const app = box.current!.closest<HTMLElement>('.app')!
    const watch = new ResizeObserver(() => app.style.setProperty('--timeline', `${box.current?.offsetHeight ?? 0}px`))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  return box
}

/** Plays the task: every step in its real length, from the first approach to the return. */
export function Timeline() {
  const { plan, outdated, planning, stopped, done, failure, mode, speed, setSpeed, cancel, retry } = usePlay()
  const step = usePlay((s) => shownFrame(s)?.step ?? null)
  const parts = useCell((s) => s.job.moves.length)
  const busy = useCell((s) => hasWork({ items: s.items, moves: s.job.moves, route: s.route }))
  const mobile = useCell((s) => s.teachTab === 'mobile')
  const drives = useCell((s) => Boolean(s.route?.points.length))
  const arm = useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
  const tick = usePlay((s) => (s.plan?.mir || s.plan?.walker ? Math.floor(s.time * 4) / 4 : 0))
  const walks = useCell((s) => s.job.moves.some((m) => m.by))
  // Something to plan, even when it is only a path to drive.
  const count = busy ? Math.max(1, parts) : 0
  const picking = useCell((s) => s.picking)
  const ready = plan !== null && !outdated
  const now = ready && step !== null ? plan.steps[step] : null
  const finished = now && (plan!.mir || plan!.walker) && tick >= now.start + now.seconds
  let [title, text] = ['Teach the first part', 'Click a box, then click where it goes.']
  if (!busy && mobile) [title, text] = ['Draw the path', 'Click on the floor where the MiR250 should drive.']
  const armTitle = () => (finished || now!.kind === 'wait' || !plan!.loads[now!.move] && now!.kind !== 'return' ? '' : now!.kind === 'return' ? `${arm}: Return` : `${arm}: ${wordsOf(now!.kind, plan!.hand).label}, ${nameOf(plan!, now!.move)}`)
  if (now && plan!.walker) {
    const stage = stageAt(plan!.walker, tick)
    title = walkerTitle(plan!, tick)
    text = [stage ? stageWords[stage].text : '', armTitle() && `${armTitle()}.`, plan!.mir ? mobileText(plan!, tick) : ''].filter(Boolean).slice(0, 2).join(' ')
  } else if (now && plan!.mir) {
    title = !parts ? 'The MiR250 drives its path' : finished ? `${arm}: done` : now.kind === 'wait' ? `${arm}: waits for the MiR250` : now.kind === 'return' ? `${arm}: Return` : `${arm}: ${wordsOf(now.kind, plan!.hand).label}, ${nameOf(plan!, now.move)}`
    text = mobileText(plan!, tick)
  } else if (now) {
    title = now.kind === 'return' ? 'Return' : `${wordsOf(now.kind, plan!.hand).label}: ${nameOf(plan!, now.move)}`
    text = now.note ?? wordsOf(now.kind, plan!.hand).text
  } else if (planning && count) {
    title = plan ? 'Outdated, planning again' : 'Planning'
    text = parts ? `${walks ? 'Checking every step for collisions and balance' : 'Working out the movements and checking them for collisions'}: ${Math.floor(done)} of ${count} ${count === 1 ? 'part' : 'parts'} done.` : 'Working out the way and checking it for collisions.'
  } else if (stopped && count) {
    ;[title, text] = ['Planning stopped', 'Change something in the cell or in the task, or plan it again as it is.']
  } else if (failure && count) {
    ;[title, text] = ['This does not work yet', failure.why]
  } else if (ready) {
    title = 'Ready to play'
    text = 'Every movement is planned. No collision was found with the simplified shapes.'
  } else if (picking) title = picking === 'job-spot' ? 'Now click where it goes' : title
  const box = useTimelineHeight()
  return (
    <section ref={box} className="timeline" aria-label="Timeline" data-state={planning && count ? 'busy' : failure && count ? 'failed' : ready ? 'ready' : 'empty'}>
      <div className="tl-top">
        <Buttons ready={ready} />
        <div className="tl-now" aria-live={mode === 'playing' ? 'off' : 'polite'}>
          <strong>{title}</strong>
          <p>{text}</p>
        </div>
        {planning && count > 0 && walks && (
          <button className="button" onClick={cancel}>
            Stop planning
          </button>
        )}
        {stopped && count > 0 && (
          <button className="button" onClick={retry}>
            Plan again
          </button>
        )}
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
          <span>{plan?.mir || plan?.walker || drives || walks ? 'Total time, estimate' : 'Cycle time, estimate'}</span>
        </div>
      </div>
      {plan && count > 0 ? (
        plan.mir || plan.walker ? (
          <Rows plan={plan} off={outdated} arm={arm} />
        ) : (
          <Track plan={plan} off={outdated} />
        )
      ) : (
        <div className="tl-track tl-empty">{planning && count > 0 && <span style={{ width: `${Math.min(100, ((done + (walks ? 0.05 : 0.4)) / count) * 100)}%` }} />}</div>
      )}
    </section>
  )
}

function Clock() {
  const time = usePlay((s) => s.time)
  return <i>{time.toFixed(1)} / </i>
}

/** Every robot on one scale of time, each with how long it waits. */
function Rows({ plan, off, arm }: { plan: Plan; off: boolean; arm: string }) {
  const { mir, walker } = plan
  const idle = plan.loads.length === 0 || (walker !== undefined && plan.steps.every((s) => s.kind === 'wait'))
  const waits = (mir && !walker ? mir.waits.arm : 0) + (walker?.waits.arm ?? 0)
  return (
    <div className="tl-rows" data-rows={1 + (mir ? 1 : 0) + (walker ? 1 : 0)}>
      <div className="tl-names">
        <span>
          <strong>{arm}</strong>
          {idle ? 'No task' : `Waits ${waits.toFixed(1)} s`}
        </span>
        {mir && (
          <span>
            <strong>MiR250</strong>
            Waits {mir.waits.mir.toFixed(1)} s
          </span>
        )}
        {walker && (
          <span>
            <strong>{kinds[walker.robot].short ?? kinds[walker.robot].label}</strong>
            Waits {walker.waits.walker.toFixed(1)} s
          </span>
        )}
      </div>
      <Track plan={plan} off={off} />
      <p className="tl-key" aria-hidden>
        <span data-state="moving">Moving</span>
        <span data-state="working">Working</span>
        <span data-state="waiting">Waiting</span>
      </p>
    </div>
  )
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
  const { mir, walker } = plan
  const many = mir !== undefined || walker !== undefined
  const idle = walker !== undefined && plan.steps.every((s) => s.kind === 'wait')
  const stretch = usePlay((s) => (mir && s.mode !== 'off' ? stretchAt(mir, s.time) : null))
  const groups = plan.steps.reduce<{ move: number; start: number; seconds: number }[]>((all, s) => {
    const last = all.at(-1)
    if (last?.move === s.move) last.seconds += s.seconds
    else all.push({ move: s.move, start: s.start, seconds: s.seconds })
    return all
  }, [])
  const share = (s: number) => `${(s / plan.seconds) * 100}%`
  const label = walker && time > 0 ? walkerTitle(plan, time) : plan.steps[step] && plan.loads.length ? wordsOf(plan.steps[step].kind, plan.hand).label : 'Start'
  return (
    <div
      ref={root}
      className={`tl-track${many ? ' tl-both' : ''}`}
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
          {many || g.move === plan.loads.length ? '' : px(g.seconds) > 60 ? nameOf(plan, g.move) : px(g.seconds) > 18 ? g.move + 1 : ''}
        </span>
      ))}
      {plan.steps.map((s, i) => (
        <span
          key={i}
          className="tl-step"
          data-kind={s.kind}
          data-state={many && (s.kind === 'wait' ? 'waiting' : s.kind === 'grip' || s.kind === 'release' ? 'working' : 'moving')}
          data-now={i === step && !(many && time > s.start + s.seconds)}
          hidden={plan.loads.length === 0 || idle}
          title={`${wordsOf(s.kind, plan!.hand).label}, ${s.seconds.toFixed(1)} s`}
          style={{ left: share(s.start), width: share(s.seconds) }}
        >
          {px(s.seconds) > wordsOf(s.kind, plan!.hand).label.length * 7.4 + 10 ? (s.kind === 'wait' ? 'Waits' : wordsOf(s.kind, plan!.hand).label) : ''}
        </span>
      ))}
      {mir?.stretches.map((s, i) => {
        const label = stretchLabel(s)
        return (
          <span
            key={`m${i}`}
            className="tl-step tl-mobile"
            data-state={s.poses ? 'moving' : s.kind === 'wait' ? 'waiting' : 'working'}
            data-now={s === stretch && time <= s.start + s.seconds}
            title={`${label}, ${s.seconds.toFixed(1)} s`}
            style={{ left: share(s.start), width: share(s.seconds) }}
          >
            {px(s.seconds) > label.length * 7.4 + 10 ? label : ''}
          </span>
        )
      })}
      {walker?.jobs.flatMap((j, k) =>
        j.plan.stages.map((s) => {
          const { label: name, state } = stageWords[s.kind]
          const start = j.start + s.start
          return (
            <span
              key={`w${k} ${s.kind}`}
              className="tl-step tl-walker"
              data-state={state}
              data-now={time > 0 && time >= start && time < start + s.seconds}
              title={`${name}, ${s.seconds.toFixed(1)} s`}
              style={{ left: share(start), width: share(s.seconds) }}
            >
              {px(s.seconds) > name.length * 7.4 + 10 ? name : ''}
            </span>
          )
        }),
      )}
      <span className="tl-head" style={{ transform: `translateX(${px(time)}px)` }} />
    </div>
  )
}
