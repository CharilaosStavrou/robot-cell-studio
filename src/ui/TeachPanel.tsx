import { Suspense, lazy, useState } from 'react'
import { humanoidOf, itemName, kinds, surfaces, weightOf } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { MAX_MOVES, gridMoves, gridRoom, gridShape, itemsAfter, wordsOf } from '../cell/job.ts'
import type { Move } from '../cell/job.ts'
import type { Fix } from '../cell/fixes.ts'
import { checkPart, kg } from '../cell/load.ts'
import type { Failure } from '../cell/planner.ts'
import { onSurface } from '../cell/fit.ts'
import { SPEED } from '../cell/swing.ts'
import { ASSUMED } from '../cell/track.ts'
import { stageWords } from '../cell/walker.ts'
import { HONEST, LOWEST, WALK_SPEED, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { SUCTION, catalog, vacuumSpecs } from '../robots/catalog.ts'
import { useCell } from '../state/cell.ts'
import { shownFrame, usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { linkMoves, pointName } from '../cell/route.ts'
import { MobilePanel } from './MobilePanel.tsx'
import { NumberField } from './NumberField.tsx'

const LinePanel = lazy(() => import('./LinePanel.tsx').then((m) => ({ default: m.LinePanel })))

const holds = (i: Item) => surfaces(i).length > 0

export function TeachPanel() {
  const tab = useCell((s) => s.teachTab)
  const set = useCell((s) => s.set)
  const humanoid = useCell((s) => humanoidOf(s.items) !== undefined)
  const show = (teachTab: 'arm' | 'mobile' | 'line') => set({ teachTab, picking: null, draft: null, point: null })
  return (
    <section className="section section-teach" aria-label="Teach a task">
      <div className="section-head">
        <h2>Teach a task</h2>
        <button className="link" onClick={useCell.getState().closeTeach}>
          Done
        </button>
      </div>
      <div className="segmented teach-tabs" role="group" aria-label="What to teach">
        <button aria-pressed={tab === 'arm'} onClick={() => show('arm')}>
          {humanoid ? 'Parts' : 'Arm'}
        </button>
        <button aria-pressed={tab === 'mobile'} onClick={() => show('mobile')}>
          Mobile robot
        </button>
        <button aria-pressed={tab === 'line'} onClick={() => show('line')}>
          Production
        </button>
      </div>
      {tab === 'arm' ? <ArmTask /> : tab === 'mobile' ? <MobilePanel /> : <Suspense><LinePanel /></Suspense>}
    </section>
  )
}

function ArmTask() {
  const { items, job, picking, draft, doer, row: open, set, add } = useCell()
  const me = humanoidOf(items)
  const setOpen = (row: number | null) => set({ row })
  const [grid, setGrid] = useState(false)
  const boxes = items.filter((i) => i.kind === 'box')
  const places = items.filter((i) => i.kind !== 'box' && holds(i))
  const teaching = picking === 'job-part' || picking === 'job-spot'
  const { moves } = job
  const swap = (a: number, b: number) => {
    const next = moves.slice()
    ;[next[a], next[b]] = [next[b], next[a]]
    useCell.getState().setMoves(next)
    if (open === a) setOpen(b)
  }
  return (
    <>
      {boxes.length === 0 || places.length === 0 ? (
        <>
          <p className="blurb">
            {boxes.length === 0 ? `${me ? 'The robots need' : 'The arm needs'} something to pick up.` : 'The part needs somewhere to go: a table, a conveyor or a pallet.'}
          </p>
          <button
            className="button fit-open"
            onClick={() => {
              add(boxes.length === 0 ? 'box' : 'pallet')
              set({ selected: null })
            }}
          >
            {boxes.length === 0 ? 'Add a box' : 'Add a pallet'}
          </button>
        </>
      ) : (
        <>
          {moves.length === 0 && (
            <p className="blurb">Click a box in the view, then click where it should go. The app works out every movement in between.</p>
          )}
          <Trouble />
          {moves.length > 0 && (
            <ol className="moves">
              {moves.map((m, i) => (
                <MoveRow
                  key={`${i} ${m.part}`}
                  move={m}
                  index={i}
                  open={open === i}
                  toggle={() => setOpen(open === i ? null : i)}
                  up={i > 0 ? () => swap(i, i - 1) : undefined}
                  down={i < moves.length - 1 ? () => swap(i, i + 1) : undefined}
                  remove={() => {
                    useCell.getState().setMoves(moves.filter((_, k) => k !== i))
                    setOpen(null)
                  }}
                />
              ))}
            </ol>
          )}
          {me && <Doer kind={me.kind} doer={doer} />}
          <div className="teach-add">
            <button
              className={`button${moves.length === 0 ? ' button-main' : ''}`}
              aria-pressed={teaching}
              disabled={moves.length >= MAX_MOVES}
              onClick={() => {
                usePlay.getState().reset()
                set(teaching ? { picking: null, draft: null } : { picking: 'job-part', draft: null })
              }}
            >
              {!teaching ? (moves.length ? 'Add another part' : 'Pick a part') : draft ? 'Now click its destination' : 'Click a part now'}
            </button>
            {!grid && (
              <button
                className="button"
                onClick={() => {
                  setGrid(true)
                  set({ picking: null, draft: null })
                }}
              >
                Fill in a grid
              </button>
            )}
          </div>
          {grid && <GridForm boxes={boxes} places={places} close={() => setGrid(false)} />}
          {moves.some((m) => m.by) && me && <WalkMethod me={me} />}
          {moves.some((m) => !m.by) && <Method />}
        </>
      )}
    </>
  )
}

/** Who picks up the next part. */
function Doer({ kind, doer }: { kind: 'apollo' | 'g1'; doer: 'arm' | 'humanoid' }) {
  const arm = useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
  const set = useCell((s) => s.set)
  return (
    <div className="doer">
      <span id="doer">Who does it</span>
      <div className="segmented" role="group" aria-labelledby="doer">
        <button aria-pressed={doer === 'arm'} onClick={() => set({ doer: 'arm' })}>
          {arm}
        </button>
        <button aria-pressed={doer === 'humanoid'} onClick={() => set({ doer: 'humanoid' })}>
          {kinds[kind].short ?? kinds[kind].label}
        </button>
      </div>
    </div>
  )
}

function applyFix(fix: Fix) {
  const cell = useCell.getState()
  const studio = useStudio.getState()
  if ('items' in fix && fix.items) cell.setItems(fix.items)
  if (fix.kind === 'robot') {
    studio.setGripper(true)
    void studio.selectRobot(fix.robot)
  }
  if (fix.kind === 'moves') cell.setMoves(fix.moves)
  if (fix.kind === 'route') cell.setRoute(fix.route)
  if (fix.kind === 'gripper') studio.setGripper(true)
  if (fix.kind === 'hand') studio.setGripper(true, fix.hand)
  if (fix.kind === 'ready') {
    studio.setClosed(false)
    studio.resetPose()
  }
}

const ADVICE: Partial<Record<Failure['cause'], string>> = {
  load: 'Use a lighter or narrower part, or bring its table closer so that a stronger arm can reach it.',
  reach: 'Move the table closer to the robot, or choose another place for the part.',
  start: 'Move the arm to a free pose first, or move what it touches.',
  drive: 'Move the points of the path away from it, or move what is in the way.',
  station: 'Open a point of the path under "Mobile robot" and choose what happens there.',
  order: 'Change the order of the parts, or link them to other stations.',
  top: 'Put fewer or smaller parts on the MiR250.',
  heavy: 'Use a lighter box, or let another robot carry it.',
  size: 'Use a box of another size, or let another robot carry it.',
  height: 'Choose a table that is lower or higher.',
  edge: 'Move the box or its destination closer to an edge.',
  room: 'Leave about one metre of free floor in front of the box and in front of its destination.',
  tight: 'Move things farther apart, or choose a place closer to an edge.',
  between: 'Move the humanoid farther away from the arm, or change the order of the parts.',
}

/** Why the task cannot be done, and what would change that. */
export function Trouble() {
  const { failure, fixes, outdated } = usePlay()
  if (!failure || outdated || failure.cause === 'empty') return null
  return (
    <div className="trouble" role="alert">
      <strong>This does not work yet</strong>
      <p>{failure.why}</p>
      {fixes === null ? (
        <p className="trouble-wait">Looking for a way to make it work</p>
      ) : fixes.length === 0 ? (
        <p>No simple fix was found. {ADVICE[failure.cause] ?? 'Move things farther apart, or choose another place for the part.'}</p>
      ) : (
        <ul>
          {fixes.map((f) => (
            <li key={f.text}>
              <span>{f.text}</span>
              <button className="button" onClick={() => applyFix(f)}>
                {f.button}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const seconds = (s: number) => `${s.toFixed(1)} s`

function MoveRow({ move, index, open, toggle, up, down, remove }: {
  move: Move
  index: number
  open: boolean
  toggle: () => void
  up?: () => void
  down?: () => void
  remove: () => void
}) {
  const { items, job, route, setMoves } = useCell()
  const robot = useStudio((s) => s.robotId)
  const hand = useStudio((s) => s.hand)
  const plan = usePlay((s) => (s.outdated ? null : s.plan))
  const failed = usePlay((s) => !s.outdated && s.failure?.move === index && s.failure.cause !== 'empty' && s.failure.cause !== 'start' && s.failure.cause !== 'drive')
  const now = usePlay((s) => shownFrame(s)?.step ?? -1)
  const walker = usePlay((s) => shownFrame(s)?.walker)
  const seek = usePlay((s) => s.seek)
  const me = humanoidOf(items)
  const [part, to] = [move.part, move.to].map((id) => items.find((i) => i.id === id))
  if (!part || !to) return null
  const link = route?.points.length ? linkMoves(items, job.moves, route)[index] : null
  const steps = move.by ? [] : (plan?.steps.map((s, i) => ({ s, i })).filter(({ s }) => s.move === index) ?? [])
  const walk = move.by ? plan?.walker?.jobs.find((j) => j.move === index && j.plan.box) : undefined
  const current = move.by ? walk !== undefined && walker?.job === plan!.walker!.jobs.indexOf(walk) && walker.stage !== null : plan?.steps[now]?.move === index
  const edit = (patch: Partial<Move>) => {
    const next = { ...move, ...patch }
    const target = items.find((i) => i.id === next.to)!
    const [x, y] = onSurface(part, target, next.x, next.y, next.turn)
    setMoves(job.moves.map((m, i) => (i === index ? { ...next, x, y } : m)))
  }
  const name = itemName(part)
  return (
    <li className="move" data-failed={failed} data-now={current}>
      <div className="move-head">
        <button className="move-title" aria-expanded={open} onClick={toggle}>
          <i>{index + 1}</i>
          <span>
            <strong>{name}</strong> to {itemName(to)}
            {me && <small>{move.by ? kinds[me.kind].label : (catalog[robot].short ?? catalog[robot].name)}</small>}
          </span>
          <em>{failed ? 'Does not work' : walk ? seconds(walk.plan.seconds) : steps.length ? seconds(steps.reduce((sum, { s }) => sum + s.seconds, 0)) : ''}</em>
        </button>
        <span className="move-tools">
          <button aria-label={`Do ${name} earlier`} title="Earlier" disabled={!up} onClick={up}>
            <Arrow way="up" />
          </button>
          <button aria-label={`Do ${name} later`} title="Later" disabled={!down} onClick={down}>
            <Arrow way="down" />
          </button>
          <button aria-label={`Take ${name} out of the task`} title="Delete" onClick={remove}>
            <Arrow way="out" />
          </button>
        </span>
      </div>
      {open && (
        <div className="move-body">
          {me && (
            <label className="move-to">
              <span>Done by</span>
              <select
                value={move.by ?? 'arm'}
                onChange={(e) => {
                  const { by: _, ...rest } = move
                  setMoves(job.moves.map((m, i) => (i === index ? (e.target.value === 'arm' ? rest : { ...rest, by: 'humanoid' }) : m)))
                }}
              >
                <option value="arm">{catalog[robot].name}</option>
                <option value="humanoid">{kinds[me.kind].label}</option>
              </select>
            </label>
          )}
          <label className="move-to">
            <span>Goes to</span>
            <select
              value={move.to}
              onChange={(e) => {
                const target = items.find((i) => i.id === e.target.value)!
                const { at } = surfaces(target)[0]
                edit({ to: target.id, x: at[0], y: at[1] })
              }}
            >
              {items.filter((i) => i.id !== part.id && holds(i)).map((i) => (
                <option key={i.id} value={i.id}>
                  {itemName(i)}
                </option>
              ))}
            </select>
          </label>
          <div className="move-fields">
            <NumberField label="X" name="Distance from the middle along the width, in millimetres" value={move.x * 1000} digits={0} onChange={(v) => edit({ x: v / 1000 })} />
            <NumberField label="Y" name="Distance from the middle along the depth, in millimetres" value={move.y * 1000} digits={0} onChange={(v) => edit({ y: v / 1000 })} />
            <button className="button" onClick={() => edit({ turn: move.turn === 90 ? 0 : 90 })}>
              Turn 90°
            </button>
          </div>
          <p className="note-small">Millimetres from the middle of {itemName(to)}. {move.by && me ? `The box weighs ${kg(weightOf(part))}, and ${kinds[me.kind].label} lifts up to ${kg(humanoidSpecs[me.kind].payload.value)}.` : `${checkPart(part, robot).text}.`}</p>
          {link && link.at >= 0 && (
            <p className="note-small">The MiR250 stands at {pointName(link.at)} meanwhile, and leaves when the arm is done there.</p>
          )}
          {walk && (
            <ul className="steps">
              {walk.plan.stages.map((s) => (
                <li key={s.kind}>
                  <button aria-current={current && walker?.stage === s.kind} onClick={() => seek(walk.start + s.start + 1e-3)}>
                    <strong>{stageWords[s.kind].label}</strong>
                    <em>{seconds(s.seconds)}</em>
                    <span>{stageWords[s.kind].text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {steps.length > 0 && (
            <ul className="steps">
              {steps.map(({ s, i }) => (
                <li key={i}>
                  <button aria-current={now === i} onClick={() => seek(s.start + 1e-3)}>
                    <strong>{wordsOf(s.kind, hand).label}</strong>
                    <em>{seconds(s.seconds)}</em>
                    <span>{wordsOf(s.kind, hand).text}</span>
                    {s.note && <span className="step-note">{s.note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

const ways = { up: 'M4 10L8 6L12 10', down: 'M4 6L8 10L12 6', out: 'M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5' }
const Arrow = ({ way }: { way: keyof typeof ways }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={ways[way]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/** Lays out all boxes of one size in rows on a pallet or a table. */
function GridForm({ boxes, places, close }: { boxes: Item[]; places: Item[]; close: () => void }) {
  const { items, place, job, doer, setMoves, say } = useCell()
  const me = humanoidOf(items)
  const by = doer === 'humanoid' && me ? 'humanoid' : undefined
  const used = new Set(job.moves.map((m) => m.part))
  const left = boxes.filter((b) => !used.has(b.id))
  const sizes = [...new Map(left.map((b) => [b.size.join(), b])).values()]
  const [size, setSize] = useState(sizes[0]?.size.join())
  const [toId, setTo] = useState((places.find((p) => p.kind === 'pallet') ?? places[0]).id)
  const [shape, setShape] = useState<{ columns: number; rows: number } | null>(null)
  const to = places.find((p) => p.id === toId) ?? places[0]
  const world = itemsAfter(items, job.moves)
  const parts = left.filter((b) => b.size.join() === size && !world.some((w) => w.id === b.id && Math.abs(w.z - to.z - surfaces(to)[0].z) < 0.002 && near(w, to)))
  if (!parts.length) {
    return (
      <div className="grid-form">
        <p className="note-small">Every box that could go to {itemName(to)} is already in the task or stands there. Add or duplicate boxes first.</p>
        <button className="link" onClick={close}>
          Close
        </button>
      </div>
    )
  }
  const room = gridRoom(parts[0], to, 0, by)
  const { columns, rows } = shape ?? gridShape(parts.length, room)
  const grid = { columns: Math.min(columns, room.columns), rows: Math.min(rows, room.rows) }
  const next = gridMoves(parts, to, grid, by ? { x: me!.x, y: me!.y, turn: 0 } : place, world, 0, by)
  const spots = grid.columns * grid.rows
  return (
    <div className="grid-form">
      <label className="move-to">
        <span>Boxes</span>
        <select value={size} onChange={(e) => (setSize(e.target.value), setShape(null))}>
          {sizes.map((b) => (
            <option key={b.id} value={b.size.join()}>
              {b.size.map((v) => Math.round(v * 1000)).join(' × ')} mm, {kg(weightOf(b))}
            </option>
          ))}
        </select>
      </label>
      <label className="move-to">
        <span>Onto</span>
        <select value={to.id} onChange={(e) => (setTo(e.target.value), setShape(null))}>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {itemName(p)}
            </option>
          ))}
        </select>
      </label>
      <div className="move-fields">
        <NumberField label="Columns" name="Columns" value={grid.columns} step={1} min={1} max={room.columns} digits={0} onChange={(v) => setShape({ ...grid, columns: Math.round(v) })} />
        <NumberField label="Rows" name="Rows" value={grid.rows} step={1} min={1} max={room.rows} digits={0} onChange={(v) => setShape({ ...grid, rows: Math.round(v) })} />
      </div>
      <p className="note-small">
        {spots} {spots === 1 ? 'spot' : 'spots'}, {parts.length} {parts.length === 1 ? 'box' : 'boxes'} free. Up to {room.columns} by {room.rows} fit, with
        room for the {by ? 'hands' : 'fingers'} between them.
      </p>
      <div className="teach-add">
        <button
          className="button button-main"
          disabled={!next.length || job.moves.length + next.length > MAX_MOVES}
          onClick={() => {
            setMoves([...job.moves, ...next])
            useCell.getState().set({ picking: null, draft: null })
            if (next.length < Math.min(parts.length, spots)) say('Some spots were taken, so they were left out.')
            close()
          }}
        >
          Add {next.length} {next.length === 1 ? 'part' : 'parts'}
        </button>
        <button className="button" onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  )
}
const near = (a: Item, b: Item) => Math.abs(a.x - b.x) <= b.size[0] / 2 + b.size[1] / 2 && Math.abs(a.y - b.y) <= b.size[0] / 2 + b.size[1] / 2

function Method() {
  const speeds = useStudio((s) => catalog[s.robotId].speeds)
  const name = useStudio((s) => catalog[s.robotId].name)
  const hand = useStudio((s) => s.hand)
  const { rampUp, travel, near: slow, fingers, settle } = ASSUMED
  return (
    <details className="method">
      <summary>How the time is estimated</summary>
      <ul>
        <li>
          Every joint of the {name} stays at or below {SPEED * 100}% of its highest speed, {speeds.value.join(', ')}°/s, from the{' '}
          <a href={speeds.source} target="_blank" rel="noreferrer">
            manufacturer
          </a>
          .
        </li>
        <li>
          Assumed, because the datasheets do not say: a joint needs {rampUp} s to get to that speed. The tool moves at up to {travel} m/s,
          and {slow} m/s straight down to a part and up again.{!hand && ` The grip takes ${settle} s to build up or let go.`}
        </li>
        {hand ? (
          <li>
            The cups take hold in {vacuumSpecs.grip.value} s and let go in {vacuumSpecs.release.value.toFixed(2)} s, as in the{' '}
            <a href={vacuumSpecs.grip.source} target="_blank" rel="noreferrer">
              data sheet of the VG10
            </a>
            . {SUCTION}
          </li>
        ) : (
          <li>The fingers move at {fingers * 1000} mm/s. The manual of the 2F-85 allows 20 to 150 mm/s.</li>
        )}
        <li>Not included: delays in the controller, cameras, and waiting for parts.</li>
      </ul>
      <p>Collisions are checked with simplified shapes. This is not a safety assessment.</p>
    </details>
  )
}

/** The walking speed, which is an assumption, and what a plan with a humanoid does not say. */
export function WalkSpeed({ me }: { me: Item & { kind: 'apollo' | 'g1' } }) {
  const setItems = useCell((s) => s.setItems)
  const items = useCell((s) => s.items)
  const { usual, range } = WALK_SPEED
  return (
    <>
      <div className="fields walk-speed">
        <NumberField
          label="Walking speed"
          name="Walking speed in metres per second, an assumption"
          unit=" m/s"
          digits={2}
          step={0.1}
          fine={0.05}
          min={range[0]}
          max={range[1]}
          value={me.pace ?? usual}
          onChange={(v) => setItems(items.map((i) => (i.id === me.id ? (({ pace: _, ...rest }) => (Math.abs(v - usual) < 1e-6 ? rest : { ...rest, pace: v }))(i) : i)))}
        />
      </div>
      <p className="note-small">
        <strong>Assumption.</strong> {humanoidCatalog[me.kind].maker} gives no walking speed on its page. So {range[1]} m/s is also the most that can be set here.
      </p>
    </>
  )
}

function WalkMethod({ me }: { me: Item & { kind: 'apollo' | 'g1' } }) {
  const { name, maker } = humanoidCatalog[me.kind]
  const { payload } = humanoidSpecs[me.kind]
  return (
    <details className="method">
      <summary>How {name} is planned</summary>
      <WalkSpeed me={me} />
      <ul>
        <li>
          The box may weigh up to {payload.value} kg, from{' '}
          <a href={payload.source} target="_blank" rel="noreferrer">
            {maker}
          </a>
          .{me.kind === 'g1' && ' That is the value for the arm. It is not doubled for two hands.'}
        </li>
        <li>Calculated: every footstep, joint limits, collisions with everything in the cell, and the centre of mass while it stands and lifts.</li>
        <li>
          {HONEST.walk} {HONEST.grip}
        </li>
        <li>Assumptions: the time for bending, gripping and lifting, and that it takes boxes only from {LOWEST * 1000} mm above the floor up.</li>
      </ul>
    </details>
  )
}
