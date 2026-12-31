import { useState } from 'react'
import { itemName, makes, presets } from '../cell/items.ts'
import type { Item, Make } from '../cell/items.ts'
import { DOOR_SECONDS, RANGE, canBe, clearedBoxes, guessStack, stationOf } from '../cell/line.ts'
import type { Line } from '../cell/line.ts'
import { neckText, percents, secs, stateWords, whatWords } from '../cell/lineWords.ts'
import { WEIGHT_RANGE } from '../cell/items.ts'
import { valueOf, withWhat } from '../cell/runLine.ts'
import type { Result, WhatKey } from '../cell/runLine.ts'
import type { BatteryUse, Shares, State } from '../cell/production.ts'
import { ASSUMED } from '../cell/track.ts'
import { checkPart } from '../cell/load.ts'
import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import { nodesOf } from '../cell/route.ts'
import { SUCTION, mirSpecs } from '../robots/catalog.ts'
import { useCell } from '../state/cell.ts'
import { lineNow, useLine } from '../state/line.ts'
import { usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { Docking } from './Docking.tsx'
import { NumberField } from './NumberField.tsx'

const useArmName = () => useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
export const NOTE = 'All times are estimates. Breakdowns and people are not simulated.'

/** Production: what the line is made of, what comes out of it, and what would change that. */
export function LinePanel() {
  const { line, items } = useCell()
  if (!line) return <NoLine />
  const cleared = clearedBoxes(line, items)
  
  return (
    <>
      <p className="line-note">{NOTE}</p>
      <LineTrouble />
      <Results />
      <Setup line={line} />
      {cleared > 0 && (
        <p className="note-small">
          {cleared === 1 ? 'One box that stands' : `${cleared} boxes that stand`} on a station {cleared === 1 ? 'is' : 'are'} left out while production runs. The line brings its own parts.
        </p>
      )}
      <Method line={line} />
      <button className="link line-remove" onClick={() => useCell.getState().setLine(undefined)}>
        Remove the production setup
      </button>
    </>
  )
}

function NoLine() {
  const { items, route, add, set, startLine } = useCell()
  const mir = items.find((i) => i.kind === 'mir')
  const ready = mir ? stationOf(mir, route) >= 0 : false
  const source = items.some((i) => i.kind === 'conveyor') || ready
  const machine = items.some((i) => i.kind === 'cnc')
  const belts = items.filter((i) => i.kind === 'conveyor').length
  const target = items.some((i) => i.kind === 'pallet' || i.kind === 'table') || belts > 1 || (ready && (belts > 0 || machine))
  const put = (kind: 'conveyor' | 'pallet') => {
    add(kind)
    set({ selected: null })
  }
  return (
    <>
      <p className="blurb">
        Let the cell work through a whole shift. Parts arrive on a conveyor or on the MiR250, the arm moves them, and a CNC machine can work on them in between. You see how many
        parts come out and what holds the line up.
      </p>
      {source && target ? (
        <button className="button button-main fit-open" onClick={() => startLine() || useCell.getState().say('A conveyor or the MiR250 has to bring parts, and they need somewhere to go.')}>
          Set up production
        </button>
      ) : (
        <button className="button button-main fit-open" onClick={() => put(source ? 'pallet' : 'conveyor')}>
          {source ? 'Add a pallet for the parts' : 'Add a conveyor that brings parts'}
        </button>
      )}
      <p className="note-small">{NOTE}</p>
    </>
  )
}

function LineTrouble() {
  const { failure, outdated } = useLine()
  if (!failure || outdated) return null
  const { joints } = failure
  const { hand } = useStudio.getState()
  const part = useCell.getState().line!.part
  const strong = failure.cause === 'load' ? robotIds.filter((r) => checkPart(part, r, true, hand).ok) : []
  const { robotId } = useStudio.getState()
  const swap = failure.cause === 'load' && !checkPart(part, robotId, true, hand).ok && checkPart(part, robotId, true, hand ? undefined : 'vacuum').ok
  return (
    <div className="trouble" role="alert">
      <strong>This does not work yet</strong>
      <p>{failure.why}</p>
      {failure.cause === 'load' && strong.length === 0 && !swap && <p>No arm in this app can carry it with this gripper. Choose a lighter part in the setup.</p>}
      {swap && (
        <ul>
          <li>
            <span>{hand ? 'The fingers of the 2F-85 can hold this part.' : `The generic vacuum gripper can take this part from above. ${SUCTION}`}</span>
            <button className="button" onClick={() => useStudio.getState().setGripper(true, hand ? null : 'vacuum')}>
              Use the {hand ? '2F-85' : 'vacuum gripper'}
            </button>
          </li>
        </ul>
      )}
      {strong.length > 0 && (
        <ul>
          <li>
            <span>
              {strong.length === 1 ? 'This arm carries' : 'These arms carry'} the part: {strong.map((r) => catalog[r].short ?? catalog[r].name).join(', ')}. Or choose a lighter part in the setup.
            </span>
            <button className="button" onClick={() => void useStudio.getState().selectRobot(strong[0])}>
              Use the {catalog[strong[0]].short ?? catalog[strong[0]].name}
            </button>
          </li>
        </ul>
      )}
      {joints && (
        <ul>
          <li>
            <span>There is a free pose between the stations where the arm can wait.</span>
            <button className="button" onClick={() => useStudio.getState().setArm(joints, true, false, hand)}>
              Let it wait there
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

function Results() {
  const { result, outdated, working, progress, failure, what } = useLine()
  const arm = useArmName()
  if (!result) {
    if (failure && !working) return null
    const p = progress && !progress.after ? progress : null
    return (
      <div className="line-wait" role="status">
        <p>Planning every movement of the arm and checking it for collisions{p ? `: ${p.done} of ${p.of}` : ''}</p>
        <div className="progress">
          <span style={{ transform: `scaleX(${p ? Math.max(0.04, p.done / p.of) : 0.04})` }} />
        </div>
      </div>
    )
  }
  const { outcome, line } = result
  const [neck, gain] = neckText(result, arm)
  return (
    <div className="line-results" data-off={outdated} aria-busy={outdated}>
      <dl className="tiles">
        <div>
          <dt>Parts per hour</dt>
          <dd>{perHour(outcome.perHour)}</dd>
        </div>
        <div>
          <dt>In {hours(line.hours)}</dt>
          <dd>{outcome.parts}</dd>
        </div>
        <div>
          <dt>Cycle time</dt>
          <dd>{outcome.cycle ? `${outcome.cycle.toFixed(1)} s` : '–'}</dd>
        </div>
      </dl>
      {outcome.first === null && <p className="note-small">No part is finished in this time. Run it for longer.</p>}
      <Bar name={arm} shares={outcome.arm} />
      {outcome.machine && <Bar name="CNC machine" shares={outcome.machine} />}
      {outcome.mobile && <Bar name="MiR250" shares={outcome.mobile} />}
      <p className="line-key" aria-hidden>
        {(['working', 'waiting', 'blocked', ...(outcome.mobile ? ['away'] : [])] as State[]).map((s) => (
          <span key={s} data-state={s}>
            {stateWords[s]}
          </span>
        ))}
      </p>
      <div className="neck">
        <h3>Bottleneck</h3>
        <p>{neck}</p>
        <p className="note-small">{gain}</p>
      </div>
      {result.held > 1 && (
        <p className="note-small">
          Parts come faster than the line takes them. The queue grows to {result.queue} parts, then the conveyor is full and new parts have to wait outside, {Math.round((result.held / (line.hours * 3600)) * 100)}% of the time.
        </p>
      )}
      {result.battery && <BatteryBar use={result.battery} line={line} />}
      <WhatIf key={what?.key ?? 'none'} result={result} />
    </div>
  )
}
const perHour = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1))
const hours = (h: number) => `${Number(h.toFixed(1))} ${h === 1 ? 'hour' : 'hours'}`

function Bar({ name, shares }: { name: string; shares: Shares }) {
  const p = percents(shares)
  const keys = (Object.keys(p) as State[]).filter((k) => p[k] > 0)
  return (
    <div className="use">
      <div className="use-head">
        <strong>{name}</strong>
        <span>{keys.map((k) => `${stateWords[k].toLowerCase()} ${p[k]}%`).join(', ')}</span>
      </div>
      <div className="use-bar" aria-hidden>
        {keys.map((k) => (
          <i key={k} data-state={k} style={{ width: `${p[k]}%` }} />
        ))}
      </div>
    </div>
  )
}

/** The battery of the MiR250 over the shift. */
function BatteryBar({ use, line }: { use: BatteryUse; line: Line }) {
  const frame = usePlay((s) => {
    const v = s.mode === 'off' ? null : (lineNow()?.battery ?? null)
    return v === null ? null : Math.round(v * 100)
  })
  const now = frame ?? Math.round(use.end * 100)
  const minutes = Math.round(use.charging / 60)
  return (
    <div className="battery">
      <div className="use-head">
        <strong>MiR250 battery</strong>
        <span>{frame === null ? `${now}% at the end of ${hours(line.hours)}` : `${now}% now`}</span>
      </div>
      <div className="battery-bar" role="meter" aria-label="Battery of the MiR250" aria-valuemin={0} aria-valuemax={100} aria-valuenow={now}>
        <span style={{ width: `${now}%` }} data-low={now / 100 < line.battery.low} />
        <i style={{ left: `${line.battery.low * 100}%` }} />
      </div>
      <p className={`note-small${use.flat !== null ? ' line-bad' : ''}`}>
        {use.flat !== null
          ? `The battery would be empty after ${(use.flat / 3600).toFixed(1)} h. Let it charge earlier, or spend less time outside.`
          : use.charges
            ? `It charges ${use.charges === 1 ? 'once' : `${use.charges} times`} outside the cell, ${minutes} min in all, and the line gets no parts in that time.`
            : `It does not have to charge in this time. Lowest: ${Math.round(use.lowest * 100)}%.`}
      </p>
    </div>
  )
}

function WhatIf({ result }: { result: Result }) {
  const { what, after, afterFailure, setWhat, working, progress } = useLine()
  const arm = useArmName()
  const { line } = result
  const keys: WhatKey[] = [...(line.machine ? (['machining'] as const) : []), ...(result.neck.others.concat(result.neck).some((o) => o.who === 'belt') ? (['interval'] as const) : []), 'pace']
  const start = (key: WhatKey) => {
    const now = valueOf(line, key)
    const [low, high] = RANGE[key]
    const value = key === 'pace' ? Math.min(high, Math.round(now * 1.2 * 20) / 20) : Math.max(low, Math.round(now * 0.8))
    setWhat({ key, value })
  }
  const show = (key: WhatKey, v: number) => (key === 'pace' ? `${Math.round(v * 100)}%` : `${Number(v.toFixed(1))} s`)
  return (
    <section className="whatif" aria-label="What if">
      <h3>What if?</h3>
      <div className="segmented" role="group" aria-label="Value to change">
        {keys.map((k) => (
          <button key={k} aria-pressed={what?.key === k} onClick={() => (what?.key === k ? setWhat(null) : start(k))}>
            {k === 'machining' ? 'Machine time' : k === 'interval' ? 'Interval' : 'Arm speed'}
          </button>
        ))}
      </div>
      {!what && <p className="note-small">Change one value and see before and after side by side. Your setup stays as it is.</p>}
      {what && (
        <>
          <Value label={`${whatWords[what.key].label} would be`} of={what.key} value={what.value} onChange={(value) => setWhat({ key: what.key, value })} />
          {afterFailure ? (
            <p className="note-small line-bad">That does not work: {afterFailure.why}</p>
          ) : (
            <Compare before={result} after={after} title={whatWords[what.key].label} show={(l) => show(what.key, valueOf(l, what.key))} arm={arm} busy={working} done={progress?.after ? progress.done / progress.of : 0} />
          )}
          <div className="teach-add">
            <button
              className="button"
              disabled={!after}
              onClick={() => {
                const now = useCell.getState().line
                if (now) useCell.getState().setLine(withWhat(now, what))
                setWhat(null)
              }}
            >
              Use this value
            </button>
            <button className="button" onClick={() => setWhat(null)}>
              Close
            </button>
          </div>
        </>
      )}
    </section>
  )
}

const short = { machine: 'Machine', belt: 'Conveyor', arm: 'Arm', mobile: 'MiR250', change: 'Pallet change', battery: 'Battery' }
function Compare({ before, after, title, show, arm, busy, done }: {
  before: Result
  after: Result | null
  title: string
  show: (line: Line) => string
  arm: string
  busy: boolean
  done: number
}) {
  const [a, b] = [before.outcome, after?.outcome]
  const sign = (v: number, digits: number) => (Math.abs(v) < 0.5 / 10 ** digits ? 'the same' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`)
  const work = (s: Shares | null | undefined) => (s ? `${Math.round(s.working * 100)}%` : '–')
  const rows: [string, string, string, string?][] = [
    ['Parts per hour', perHour(a.perHour), b ? perHour(b.perHour) : '', b && sign(b.perHour - a.perHour, 1)],
    [`Parts in ${hours(before.line.hours)}`, String(a.parts), b ? String(b.parts) : '', b && sign(b.parts - a.parts, 0)],
    ['Cycle time', a.cycle ? `${a.cycle.toFixed(1)} s` : '–', b ? (b.cycle ? `${b.cycle.toFixed(1)} s` : '–') : ''],
    [`${arm} working`, work(a.arm), work(b?.arm)],
    ...(a.machine ? [['Machine working', work(a.machine), work(b?.machine)] as [string, string, string]] : []),
    ...(a.mobile ? [['MiR250 working', work(a.mobile), work(b?.mobile)] as [string, string, string]] : []),
    ['Bottleneck', short[before.neck.who], after ? short[after.neck.who] : ''],
  ]
  return (
    <table className="compare" aria-busy={busy && !after}>
      <thead>
        <tr>
          <th scope="col">
            <span className="hidden">Result</span>
          </th>
          <th scope="col">Now</th>
          <th scope="col">What if</th>
        </tr>
      </thead>
      <tbody>
        <tr className="compare-value">
          <th scope="row">{title}</th>
          <td>{show(before.line)}</td>
          <td>{after ? show(after.line) : ''}</td>
        </tr>
        {rows.map(([name, x, y, change]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{x}</td>
            <td>
              {after ? y : <span className="compare-wait">{done > 0 ? `${Math.round(done * 100)}%` : '…'}</span>}
              {after && change && <em data-good={change.startsWith('+')} data-bad={change.startsWith('−')}>{change}</em>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** One of the three values a "what if" can change. */
function Value({ label, of, value, onChange }: { label: string; of: WhatKey; value: number; onChange: (v: number) => void }) {
  const [min, max] = RANGE[of]
  return of === 'pace' ? (
    <Row label={label} value={value * 100} min={min * 100} max={max * 100} step={5} digits={0} unit="%" onChange={(v) => onChange(v / 100)} />
  ) : (
    <Row label={label} value={value} min={min} max={max} step={5} digits={1} unit=" s" onChange={onChange} />
  )
}
function Row(p: { label: string; value: number; min: number; max: number; step: number; digits: number; unit: string; onChange: (v: number) => void }) {
  return <NumberField className="field-row" name={p.label} {...p} />
}

function Setup({ line }: { line: Line }) {
  const { items, setLine, route } = useCell()
  const missing = useLine((s) => s.failure !== null)
  const [open, setOpen] = useState(false)
  const put = (patch: Partial<Line>) => setLine({ ...line, ...patch })
  const kindOf = (id: string) => items.find((i) => i.id === id)?.kind
  const [from, to] = [kindOf(line.from), kindOf(line.to)]
  const belts = from === 'conveyor' || to === 'conveyor'
  const mir = items.find((i) => i.kind === 'mir')
  const station = mir && route ? nodesOf(mir, route)[stationOf(mir, route)] : undefined
  const choices = (role: 'from' | 'machine' | 'to') => items.filter((i) => canBe(role, i))
  const target = (id: string) => {
    const item = items.find((i) => i.id === id)!
    put({ to: id, ...((item.kind === 'pallet' || item.kind === 'table') && { stack: guessStack(line.part, item) }) })
  }
  const part = (make: Make) => {
    const next = { make, size: [...presets[make].size] as Item['size'], weight: presets[make].weight }
    const on = items.find((i) => i.id === line.to)
    put({ part: next, ...((to === 'pallet' || to === 'table') && on && { stack: guessStack(next, on) }) })
  }
  const stack = (patch: Partial<Line['stack']>) => put({ stack: { ...line.stack, ...patch } })
  return (
    <details className="line-setup" open={open || missing} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Setup</summary>
      <Pick label="Parts come from" value={line.from} items={choices('from')} onChange={(id) => put({ from: id })} />
      <Pick label="Machine" value={line.machine ?? ''} items={choices('machine')} none="No machine" onChange={(id) => put({ machine: id || null })} />
      <Pick label="Parts go to" value={line.to} items={choices('to')} onChange={target} />
      <label className="move-to">
        <span>Part</span>
        <select value={line.part.make} onChange={(e) => part(e.target.value as Make)}>
          {makes.map((m) => (
            <option key={m} value={m}>
              {presets[m].label}
            </option>
          ))}
        </select>
      </label>
      <Row label="Weight" value={line.part.weight} min={WEIGHT_RANGE[0]} max={WEIGHT_RANGE[1]} step={0.5} digits={2} unit=" kg" onChange={(weight) => put({ part: { ...line.part, weight } })} />
      {line.machine && <Row label="Machine time per part" value={line.machining} min={RANGE.machining[0]} max={RANGE.machining[1]} step={5} digits={1} unit=" s" onChange={(machining) => put({ machining })} />}
      {from === 'conveyor' && (
        <Row label="A new part every" value={line.belt.interval} min={RANGE.interval[0]} max={RANGE.interval[1]} step={5} digits={1} unit=" s" onChange={(interval) => put({ belt: { ...line.belt, interval } })} />
      )}
      {belts && <Row label="Conveyor speed" value={line.belt.speed} min={RANGE.speed[0]} max={RANGE.speed[1]} step={0.05} digits={2} unit=" m/s" onChange={(speed) => put({ belt: { ...line.belt, speed } })} />}
      <Row label="Arm speed" value={line.pace * 100} min={10} max={100} step={5} digits={0} unit="%" onChange={(v) => put({ pace: v / 100 })} />
      {(from === 'mir' || to === 'mir') && (
        <>
          <Row label="Parts per trip" value={line.trip.count} min={RANGE.count[0]} max={RANGE.count[1]} step={1} digits={0} unit="" onChange={(count) => put({ trip: { ...line.trip, count: Math.round(count) } })} />
          <Row label="Time outside the cell" value={line.trip.away} min={RANGE.away[0]} max={RANGE.away[1]} step={10} digits={0} unit=" s" onChange={(away) => put({ trip: { ...line.trip, away } })} />
          <Row label="Battery at the start" value={line.battery.start * 100} min={RANGE.battery[0] * 100} max={100} step={5} digits={0} unit="%" onChange={(v) => put({ battery: { ...line.battery, start: v / 100 } })} />
          <Row label="Charge when below" value={line.battery.low * 100} min={RANGE.low[0] * 100} max={RANGE.low[1] * 100} step={5} digits={0} unit="%" onChange={(v) => put({ battery: { ...line.battery, low: v / 100, full: Math.max(line.battery.full, v / 100 + 0.05) } })} />
          <Row label="Charge up to" value={line.battery.full * 100} min={line.battery.low * 100 + 5} max={100} step={5} digits={0} unit="%" onChange={(v) => put({ battery: { ...line.battery, full: v / 100 } })} />
          {station && <Docking node={station} part={line.part} />}
        </>
      )}
      {(to === 'pallet' || to === 'table') && (
        <>
          <Row label="Columns" value={line.stack.columns} min={1} max={RANGE.grid[1]} step={1} digits={0} unit="" onChange={(v) => stack({ columns: Math.round(v) })} />
          <Row label="Rows" value={line.stack.rows} min={1} max={RANGE.grid[1]} step={1} digits={0} unit="" onChange={(v) => stack({ rows: Math.round(v) })} />
          <Row label="Layers" value={line.stack.layers} min={1} max={RANGE.layers[1]} step={1} digits={0} unit="" onChange={(v) => stack({ layers: Math.round(v) })} />
          <Row label={`Time to change the ${to}`} value={line.change} min={RANGE.change[0]} max={RANGE.change[1]} step={10} digits={0} unit=" s" onChange={(change) => put({ change })} />
        </>
      )}
      <Row label="Run for" value={line.hours} min={RANGE.hours[0]} max={RANGE.hours[1]} step={1} digits={1} unit=" h" onChange={(h) => put({ hours: h })} />
    </details>
  )
}

function Pick({ label, value, items, none, onChange }: { label: string; value: string; items: Item[]; none?: string; onChange: (id: string) => void }) {
  const known = items.some((i) => i.id === value) || (none !== undefined && value === '')
  return (
    <label className="move-to">
      <span>{label}</span>
      <select value={known ? value : 'gone'} onChange={(e) => onChange(e.target.value)}>
        {!known && (
          <option value="gone" disabled>
            Please choose
          </option>
        )}
        {none !== undefined && <option value="">{none}</option>}
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {itemName(i)}
          </option>
        ))}
      </select>
    </label>
  )
}

function Method({ line }: { line: Line }) {
  const { items } = useCell()
  const kinds = [line.from, line.to].map((id) => items.find((i) => i.id === id)?.kind)
  const mir = kinds.includes('mir')
  const stack = kinds[1] === 'pallet' || kinds[1] === 'table'
  return (
    <details className="method">
      <summary>How this is worked out</summary>
      <ul>
        <li>Every movement of the arm is planned once and checked for collisions, like a taught task. The run then puts these times in order, second by second, for the whole shift.</li>
        <li>
          The arm uses {Math.round(line.pace * 100)}% of the joint speed in its data sheet. Its acceleration is assumed: full speed after {ASSUMED.rampUp} s.
        </li>
        {line.machine && (
          <li>
            The arm only enters when the door is fully open, and the door only moves when the arm is out. Assumed: the door takes {secs(DOOR_SECONDS)} each way. The machine is a generic shape, not a real model.
          </li>
        )}
        {kinds.includes('conveyor') && <li>A sensor stops each part where the arm picks it. The parts behind it close up and wait. On the way out, parts leave the cell at the end of the belt.</li>}
        {stack && <li>When the {kinds[1]} is full, the arm waits while it is replaced by an empty one. Who does that is not simulated.</li>}
        {mir && <li>The MiR250 drives its path in, stands while the arm works, and drives on to the end of the path. There it leaves the picture for the time you set. What happens outside is not simulated.</li>}
        {mir && (
          <li>
            Battery: up to {mirSpecs.runFull.value} h of driving with full payload, {mirSpecs.runEmpty.value} h without, {mirSpecs.standby.value} h standing, and up to {mirSpecs.charging.value} min of driving for one minute of charging (
            <a href={mirSpecs.runFull.source} target="_blank" rel="noreferrer">
              MiR
            </a>
            ). A real battery that is older or cold does less. Assumed: use rises evenly with the load, and outside the cell the MiR250 drives all the time.
          </li>
        )}
        <li>Working means moving, or cutting and moving the door. Waiting means there is nothing to do yet. Blocked means a part is ready, but there is no place for it, or something is in the way.</li>
        <li>The bottleneck is found by trying: each one is made 10% quicker, and the one that brings the most extra parts is named.</li>
        <li>Not included: breakdowns, breaks, tool changes, quality checks, rejected parts and people. This is not a safety assessment.</li>
      </ul>
    </details>
  )
}
