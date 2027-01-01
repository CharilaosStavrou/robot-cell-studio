import { useState } from 'react'
import { itemName, makes, presets } from '../cell/items.ts'
import type { Item, Make } from '../cell/items.ts'
import { DOOR_SECONDS, RANGE, canBe, clearedBoxes, guessStack, powerOf, stationOf } from '../cell/line.ts'
import type { Failure } from '../cell/planner.ts'
import type { Line } from '../cell/line.ts'
import { neckText, percents, secs, stateWords, whatWords } from '../cell/lineWords.ts'
import { WEIGHT_RANGE } from '../cell/items.ts'
import { valueOf, withWhat } from '../cell/runLine.ts'
import type { Result, WhatKey } from '../cell/runLine.ts'
import { FAULT_RANGE, SHIFTS, breaks, usualFault } from '../cell/faults.ts'
import type { Many } from '../cell/many.ts'
import { oeeOf } from '../cell/oee.ts'
import type { Times } from '../cell/losses.ts'
import { POWER_RANGE } from '../cell/power.ts'
import { WALK_SPEED } from '../robots/humanoidCatalog.ts'
import { humanoidOf } from '../cell/items.ts'
import { BatteryCurve, NoStation, PowerSetup, WaitsFor, WalkerMethod, Who, span } from './WalkerLine.tsx'
import './line.css'
import type { BatteryUse, Shares, State } from '../cell/production.ts'
import { workOf } from '../cell/split.ts'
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
import { useMany } from '../state/shifts.ts'
import { Breakdowns, ShiftPick } from './Breakdowns.tsx'
import { Docking } from './Docking.tsx'
import { NumberField } from './NumberField.tsx'
import { OeePart, pct1 } from './Oee.tsx'

const useArmName = () => useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
/** What does the line is called: the arm, or the humanoid. */
const useWorker = () => {
  const arm = useArmName()
  return useCell((s) => (s.line?.by ? (humanoidOf(s.items) ? itemName(humanoidOf(s.items)!) : 'The humanoid') : arm))
}
const NOTE = 'All times are estimates. People are not simulated, and breakdowns only when you set them.'

/** Production: what the line is made of, what comes out of it, and what would change that. */
export function LinePanel() {
  const { line, items } = useCell()
  const worker = useWorker()
  if (!line) return <NoLine />
  const cleared = clearedBoxes(line, items)
  return (
    <>
      <p className="line-note">{NOTE}</p>
      <Who line={line} />
      <Breakdowns line={line} robot={worker} />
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
  const { items, route, add, set, startLine, doer } = useCell()
  // A humanoid can also take boxes from a table.
  const walks = doer === 'humanoid' && humanoidOf(items) !== undefined && items.some((i) => i.kind === 'table')
  const mir = items.find((i) => i.kind === 'mir')
  const ready = mir ? stationOf(mir, route) >= 0 : false
  const source = items.some((i) => i.kind === 'conveyor') || ready || walks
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
        Let the cell work through a whole shift. Parts arrive on a conveyor or on the MiR250, an arm moves them, and a CNC machine can work on them in between. Or a
        humanoid carries boxes from a conveyor or a table to a pallet, with its battery. You see how many parts come out and what holds the line up.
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
  if (useCell.getState().line!.by) return <WalkerTrouble failure={failure} />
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

/** Why a humanoid cannot do the line, with the ways out that are known to work. */
function WalkerTrouble({ failure }: { failure: Failure }) {
  const { items, setLine } = useCell()
  const line = useCell.getState().line!
  const each = line.stack.columns * line.stack.rows
  // Every place below this layer has been planned already, or is known to be low enough.
  const layers = failure.place === undefined ? 0 : Math.floor(failure.place / Math.max(1, each))
  const stacks = ['pallet', 'table'].includes(items.find((i) => i.id === line.to)?.kind ?? '')
  const large = presets.large
  const box = failure.cause === 'heavy' || failure.cause === 'size' || failure.cause === 'tight'
  const isLarge = line.part.weight === large.weight && line.part.size.every((v, k) => v === large.size[k])
  const { by: _, ...arm } = line
  return (
    <div className="trouble" role="alert">
      <strong>This does not work yet</strong>
      <p>{failure.why}</p>
      <ul>
        {stacks && layers > 0 && (
          <li>
            <span>{layers === 1 ? 'One layer works.' : `${layers} layers work.`}</span>
            <button className="button" onClick={() => setLine({ ...line, stack: { ...line.stack, layers } })}>
              Stack {layers} {layers === 1 ? 'layer' : 'layers'}
            </button>
          </li>
        )}
        {box && !isLarge && (
          <li>
            <span>
              The large carton is made for two hands: {large.size.map((v) => v * 1000).join(' × ')} mm, {large.weight} kg.
            </span>
            <button className="button" onClick={() => setLine({ ...line, part: { make: 'large', size: [...large.size], weight: large.weight }, ...(stacks && { stack: guessStack({ make: 'large', size: large.size, weight: large.weight }, items.find((i) => i.id === line.to)!, 'humanoid') }) })}>
              Use the large carton
            </button>
          </li>
        )}
        {line.machine !== null && (
          <li>
            <span>Then boxes go straight to their destination.</span>
            <button className="button" onClick={() => setLine({ ...line, machine: null })}>
              Leave the machine out
            </button>
          </li>
        )}
        {failure.cause === 'empty' && (
          <li>
            <span>The arm works with machines and with the MiR250.</span>
            <button className="button" onClick={() => setLine(arm)}>
              Let the arm do it
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}

function Results() {
  const { kit, result, outdated, working, progress, failure, what, run, stopped, cancel, retry } = useLine()
  const many = useMany(kit)
  const arm = useWorker()
  const by = useCell((s) => s.line?.by)
  if (stopped) {
    return (
      <div className="line-wait" role="status">
        <p>Planning stopped. It begins again when something changes.</p>
        <button className="button" onClick={retry}>
          Plan it now
        </button>
      </div>
    )
  }
  const stop = by && working && (!result || outdated) && (
    <button className="button line-stop" onClick={cancel}>
      Stop planning
    </button>
  )
  if (!result) {
    if (failure && !working) return null
    const p = progress && !progress.after ? progress : null
    return (
      <div className="line-wait" role="status">
        <p>{by ? `Planning every walk of ${arm} once and checking it for collisions` : 'Planning every movement of the arm and checking it for collisions'}{p ? `: ${Math.floor(p.done)} of ${p.of}` : ''}</p>
        <div className="progress">
          <span style={{ transform: `scaleX(${p ? Math.max(0.04, p.done / p.of) : 0.04})` }} />
        </div>
        {stop}
      </div>
    )
  }
  const { outcome, line } = result
  const broken = breaks(line.faults)
  // With breakdowns one shift says little, so the average of many stands here.
  const mean = broken && many ? { ...result, outcome: { ...outcome, cycle: many.boxes ? (line.hours * 3600) / many.boxes : null, arm: { ...outcome.arm, working: workOf(many.split) } } } : result
  const [neck, gain] = neckText(mean, arm)
  const { duty } = result
  const box = line.by ? 'Boxes' : 'Parts'
  const inShift = broken ? ` in shift ${line.faults!.shift}` : ''
  const put = broken ? many && many.boxes : outcome.parts
  const times = broken ? many && many.times : result.times
  return (
    <>
    {stop && (
      <div className="line-wait" role="status">
        <p>Planning again{progress && !progress.after ? `: ${Math.floor(progress.done)} of ${progress.of}` : ''}</p>
        {stop}
      </div>
    )}
    <div className="line-results" data-off={outdated} aria-busy={outdated}>
      <dl className="tiles">
        <div>
          <dt>{box} per hour</dt>
          <dd>{put === null ? '…' : perHour(put / line.hours)}</dd>
        </div>
        <div>
          <dt>In {hours(line.hours)}</dt>
          <dd>{put === null ? '…' : Math.round(put)}</dd>
        </div>
        <div>
          <dt>{line.by ? 'One box takes' : 'Cycle time'}</dt>
          <dd>{line.by ? `${result.arm.toFixed(1)} s` : mean.outcome.cycle ? `${mean.outcome.cycle.toFixed(1)} s` : '–'}</dd>
        </div>
      </dl>
      {broken && (
        <p className="note-small">
          {many
            ? `The average of ${SHIFTS} shifts. 8 of 10 shifts bring ${many.low === many.high ? many.low : `${many.low} to ${many.high}`} ${box.toLowerCase()}, and ${Math.round(many.calm * 100)}% of them have no breakdown at all.`
            : `Running ${SHIFTS} shifts with breakdowns…`}
        </p>
      )}
      {broken && run && <ShiftPick line={line} run={run} many={many} robot={arm} what={box.toLowerCase()} />}
      {duty && (
        <p className="note-small">
          {result.arm.toFixed(1)} s is the average walk with a box, there and back. Over the whole shift, with waiting and the battery, a box is put down every {mean.outcome.cycle ? `${mean.outcome.cycle.toFixed(1)} s` : '–'}.
        </p>
      )}
      {duty && <NoStation result={result} />}
      {outcome.first === null && <p className="note-small">No part is finished in this time. Run it for longer.</p>}
      {/* Of a humanoid it matters only that it stands there. What it waits for is said below. */}
      <Bar name={`${arm}${inShift}`} shares={duty ? { ...outcome.arm, waiting: outcome.arm.waiting + outcome.arm.blocked, blocked: 0 } : outcome.arm} seconds={duty ? line.hours * 3600 : undefined} />
      {outcome.machine && <Bar name={`CNC machine${inShift}`} shares={outcome.machine} />}
      {outcome.mobile && <Bar name={`MiR250${inShift}`} shares={outcome.mobile} />}
      <p className="line-key" aria-hidden>
        {(['working', 'waiting', ...(duty ? [] : ['blocked']), ...(outcome.mobile ? ['away'] : []), ...(duty ? ['battery'] : []), ...(broken ? ['down'] : [])] as State[]).map((s) => (
          <span key={s} data-state={s}>
            {stateWords[s]}
          </span>
        ))}
      </p>
      {duty && run && <WaitsFor run={run} />}
      <div className="neck">
        <h3>Bottleneck</h3>
        <p>{neck}</p>
        <p className="note-small">{gain}</p>
      </div>
      {times && <OeePart times={times} name={arm} shifts={broken ? SHIFTS : null} what={box.toLowerCase()} />}
      {result.held > 1 && (
        <p className="note-small">
          {broken && `Shift ${line.faults!.shift}: `}
          {line.by ? `${broken ? 'boxes' : 'Boxes'} come faster than ${arm} takes them. ` : `${broken ? 'parts' : 'Parts'} come faster than the line takes them. `}
          {result.queue > 1 ? `The queue grows to ${result.queue} ${box.toLowerCase()}, then the conveyor is full and new ${box.toLowerCase()} have` : 'There is one place for a box, so new ones have'} to wait outside, {Math.round((result.held / (line.hours * 3600)) * 100)}% of the time.
        </p>
      )}
      {result.battery && <BatteryBar use={result.battery} line={line} />}
      {duty && run && <BatteryCurve run={run} result={result} />}
      <WhatIf key={what?.key ?? 'none'} result={result} />
    </div>
    </>
  )
}
const perHour = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1))
const hours = (h: number) => `${Number(h.toFixed(1))} ${h === 1 ? 'hour' : 'hours'}`

/** With the seconds of the whole run it also says how long each part of it is. */
function Bar({ name, shares, seconds }: { name: string; shares: Shares; seconds?: number }) {
  const p = percents(shares)
  const keys = (Object.keys(p) as State[]).filter((k) => (seconds ? shares[k] * seconds >= 1 : p[k] > 0))
  const words = (k: State) => (seconds ? `${k === 'battery' ? 'lost to the battery' : stateWords[k].toLowerCase()} ${span(shares[k] * seconds)}` : `${stateWords[k].toLowerCase()} ${p[k]}%`)
  return (
    <div className="use">
      <div className="use-head">
        <strong>{name}</strong>
        <span>{keys.map(words).join(', ')}</span>
      </div>
      <div className="use-bar" aria-hidden>
        {keys.map((k) => (
          <i key={k} data-state={k} style={{ width: `${seconds ? shares[k] * 100 : p[k]}%` }} />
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
  const { kit, what, after, afterLean, afterFailure, setWhat, working, progress, cancel } = useLine()
  const [many, manyAfter] = [useMany(kit), useMany(after ? afterLean : null)]
  const arm = useWorker()
  const { line } = result
  const items = useCell((s) => s.items)
  const now = { line, items }
  const swaps = powerOf(line).way === 'swap'
  const own: WhatKey[] = line.by ? ['walk', ...(swaps ? (['swap', 'count'] as const) : []), 'way', 'interval'] : [...(line.machine ? (['machining'] as const) : []), ...(result.neck.others.concat(result.neck).some((o) => o.who === 'belt') ? (['interval'] as const) : []), 'pace']
  const keys: WhatKey[] = [...own, 'between', ...(line.faults?.robot ? (['repair'] as const) : [])]
  const start = (key: WhatKey) => {
    const was = valueOf(now, key)
    const [low, high] = rangeOf(key)
    const value =
      key === 'pace' ? Math.min(high, Math.round(was * 1.2 * 20) / 20)
      : key === 'way' ? 1 - was
      : key === 'between' ? (was ? Math.min(high, was * 2) : usualFault.between)
      : key === 'count' ? (was > low ? was - 1 : was + 1)
      : key === 'walk' ? (was > 0.5 ? Math.round((was - 0.2) * 20) / 20 : high)
      : Math.max(low, Math.round(was * 0.8))
    setWhat({ key, value })
  }
  const show = (key: WhatKey, v: number) =>
    key === 'between' && !v ? 'never' : key === 'between' ? `${Number(v.toFixed(1))} h` : key === 'repair' ? `${Number(v.toFixed(1))} min` : key === 'pace' ? `${Math.round(v * 100)}%` : key === 'way' ? (v ? 'Charge' : 'Swap') : key === 'count' ? String(v) : key === 'walk' ? `${Number(v.toFixed(2))} m/s` : `${Number(v.toFixed(1))} s`
  return (
    <section className="whatif" aria-label="What if">
      <h3>What if?</h3>
      <div className="segmented" role="group" aria-label="Value to change">
        {keys.map((k) => (
          <button key={k} aria-pressed={what?.key === k} onClick={() => (what?.key === k ? setWhat(null) : start(k))}>
            {short[k] ?? (k === 'way' ? (swaps ? 'Charge instead' : 'Swap instead') : '')}
          </button>
        ))}
      </div>
      {!what && <p className="note-small">Change one value and see before and after side by side. Your setup stays as it is.</p>}
      {what && (
        <>
          {what.key === 'way' ? (
            <p className="note-small">{what.value ? 'It stands at the station until its own battery is full.' : 'It changes its battery for one that is charged.'}</p>
          ) : (
            <Value label={`${whatWords[what.key].label} would be`} of={what.key} value={what.value} onChange={(value) => setWhat({ key: what.key, value })} />
          )}
          {afterFailure ? (
            <p className="note-small line-bad">That does not work: {afterFailure.why}</p>
          ) : (
            <Compare before={result} after={after} many={[many, manyAfter]} title={whatWords[what.key].label} show={(r) => show(what.key, r.what?.value ?? valueOf(now, what.key))} arm={arm} busy={working} done={progress?.after ? progress.done / progress.of : 0} />
          )}
          <div className="teach-add">
            <button
              className="button"
              disabled={!after}
              onClick={() => {
                useCell.getState().commit()
                const now = useCell.getState().line
                if (now) useCell.setState(withWhat({ line: now, items: useCell.getState().items }, what))
                useCell.getState().commit()
                setWhat(null)
              }}
            >
              Use this value
            </button>
            <button className="button" onClick={() => (working && !after && line.by ? cancel() : setWhat(null))}>
              {working && !after && line.by ? 'Stop planning' : 'Close'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

const short: Partial<Record<WhatKey, string>> = { machining: 'Machine time', interval: 'Interval', pace: 'Arm speed', walk: 'Walking speed', swap: 'Swap time', count: 'Batteries', between: 'Breakdowns', repair: 'Repair time' }
const rangeOf = (key: WhatKey): readonly [number, number] => (key === 'walk' ? WALK_SPEED.range : key === 'swap' || key === 'count' ? POWER_RANGE[key] : key === 'way' ? [0, 1] : key === 'between' || key === 'repair' ? FAULT_RANGE[key] : RANGE[key])
const culprits = { machine: 'Machine', belt: 'Conveyor', arm: 'Arm', mobile: 'MiR250', change: 'Pallet change', battery: 'Battery' }
function Compare({ before, after, many, title, show, arm, busy, done }: {
  before: Result
  after: Result | null
  /** The averages of both, where something can break down. */
  many: [Many | null, Many | null]
  title: string
  show: (result: Result) => string
  arm: string
  busy: boolean
  done: number
}) {
  const [a, b] = [before, after].map((r, i) => r && seen(r, many[i])) as [Seen | null, Seen | null]
  const sign = (v: number, digits: number) => (Math.abs(v) < 0.5 / 10 ** digits ? 'the same' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`)
  const work = (s: Shares | null | undefined) => (s ? `${Math.round(s.working * 100)}%` : '–')
  const average = many[0] !== null || (after !== null && breaks(after.line.faults)) || breaks(before.line.faults)
  const cell = (s: Seen | null, text: (s: Seen) => string) => (s ? text(s) : '…')
  const what = before.duty ? 'Boxes' : 'Parts'
  const name = (r: Result) => (r.duty?.stopped != null ? 'Battery' : r.duty && r.neck.who === 'arm' ? arm : culprits[r.neck.who])
  const rows: [string, string, string, string?][] = [
    [`${what} per hour`, cell(a, (s) => perHour(s.parts / s.hours)), cell(b, (s) => perHour(s.parts / s.hours)), a && b ? sign(b.parts / b.hours - a.parts / a.hours, 1) : undefined],
    [`${what} in ${hours(before.line.hours)}`, cell(a, (s) => String(Math.round(s.parts))), cell(b, (s) => String(Math.round(s.parts))), a && b ? sign(b.parts - a.parts, 0) : undefined],
    [before.duty ? 'A box every' : 'Cycle time', cell(a, (s) => s.cycle), cell(b, (s) => s.cycle)],
    [`OEE of ${arm}`, cell(a, (s) => pct1(oeeOf(s.times).oee)), cell(b, (s) => pct1(oeeOf(s.times).oee))],
    ...(average ? [['Lost to breakdowns', cell(a, (s) => span(s.times.lost.down)), cell(b, (s) => span(s.times.lost.down))] as [string, string, string]] : [
      [`${arm} working`, work(before.outcome.arm), work(after?.outcome.arm)],
      ...(before.outcome.machine ? [['Machine working', work(before.outcome.machine), work(after?.outcome.machine)]] : []),
      ...(before.outcome.mobile ? [['MiR250 working', work(before.outcome.mobile), work(after?.outcome.mobile)]] : []),
    ] as [string, string, string][]),
    ...(before.duty ? [['Lost to the battery', cell(a, (s) => span(s.times.lost.battery)), cell(b, (s) => span(s.times.lost.battery))]] as [string, string, string][] : []),
    ...(before.duty && !average ? [['Stops at the station', String(before.duty.stops), after?.duty ? String(after.duty.stops) : '']] as [string, string, string][] : []),
    ['Bottleneck', name(before), after ? name(after) : ''],
  ]
  return (
    <>
    {average && <p className="note-small">Averages of {SHIFTS} shifts.</p>}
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
          <td>{show(before)}</td>
          <td>{after ? show(after) : ''}</td>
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
    </>
  )
}
/** What a line comes to: of one shift, or the average of many when something can break down. Null until that is there. */
interface Seen {
  parts: number
  hours: number
  cycle: string
  times: Times
}
function seen({ line, outcome, times }: Result, many: Many | null): Seen | null {
  const { hours } = line
  if (!breaks(line.faults)) return { parts: outcome.parts, hours, cycle: outcome.cycle ? `${outcome.cycle.toFixed(1)} s` : '–', times }
  return many && { parts: many.boxes, hours, cycle: many.boxes ? `${((hours * 3600) / many.boxes).toFixed(1)} s` : '–', times: many.times }
}

/** One of the values a "what if" can change. */
function Value({ label, of, value, onChange }: { label: string; of: WhatKey; value: number; onChange: (v: number) => void }) {
  const [min, max] = rangeOf(of)
  if (of === 'walk') return <Row label={label} value={value} min={min} max={max} step={0.1} digits={2} unit=" m/s" onChange={onChange} />
  if (of === 'count') return <Row label={label} value={value} min={min} max={max} step={1} digits={0} unit="" onChange={(v) => onChange(Math.round(v))} />
  if (of === 'between') return <Row label={label} value={value} min={min} max={max} step={1} digits={1} unit=" h" onChange={onChange} />
  if (of === 'repair') return <Row label={label} value={value} min={min} max={max} step={5} digits={1} unit=" min" onChange={onChange} />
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
  const choices = (role: 'from' | 'machine' | 'to') => items.filter((i) => canBe(role, i, line.by))
  const target = (id: string) => {
    const item = items.find((i) => i.id === id)!
    put({ to: id, ...((item.kind === 'pallet' || item.kind === 'table') && { stack: guessStack(line.part, item, line.by) }) })
  }
  const part = (make: Make) => {
    const next = { make, size: [...presets[make].size] as Item['size'], weight: presets[make].weight }
    const on = items.find((i) => i.id === line.to)
    put({ part: next, ...((to === 'pallet' || to === 'table') && on && { stack: guessStack(next, on, line.by) }) })
  }
  const stack = (patch: Partial<Line['stack']>) => put({ stack: { ...line.stack, ...patch } })
  return (
    <details className="line-setup" open={open || missing} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Setup</summary>
      <Pick label={line.by ? 'Boxes come from' : 'Parts come from'} value={line.from} items={choices('from')} onChange={(id) => put({ from: id })} />
      {!line.by && <Pick label="Machine" value={line.machine ?? ''} items={choices('machine')} none="No machine" onChange={(id) => put({ machine: id || null })} />}
      <Pick label={line.by ? 'Boxes go to' : 'Parts go to'} value={line.to} items={choices('to')} onChange={target} />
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
      {(from === 'conveyor' || line.by) && (
        <Row label={line.by ? 'A new box every' : 'A new part every'} value={line.belt.interval} min={RANGE.interval[0]} max={RANGE.interval[1]} step={5} digits={1} unit=" s" onChange={(interval) => put({ belt: { ...line.belt, interval } })} />
      )}
      {belts && <Row label="Conveyor speed" value={line.belt.speed} min={RANGE.speed[0]} max={RANGE.speed[1]} step={0.05} digits={2} unit=" m/s" onChange={(speed) => put({ belt: { ...line.belt, speed } })} />}
      {!line.by && <Row label="Arm speed" value={line.pace * 100} min={10} max={100} step={5} digits={0} unit="%" onChange={(v) => put({ pace: v / 100 })} />}
      {!line.by && (from === 'mir' || to === 'mir') && (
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
      {line.by && <PowerSetup line={line} />}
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
        {line.by ? (
          <WalkerMethod line={line} />
        ) : (
          <>
            <li>Every movement of the arm is planned once and checked for collisions, like a taught task. The run then puts these times in order, second by second, for the whole shift.</li>
            <li>
              The arm uses {Math.round(line.pace * 100)}% of the joint speed in its data sheet. Its acceleration is assumed: full speed after {ASSUMED.rampUp} s.
            </li>
          </>
        )}
        {line.machine && (
          <li>
            The arm only enters when the door is fully open, and the door only moves when the arm is out. Assumed: the door takes {secs(DOOR_SECONDS)} each way. The machine is a generic shape, not a real model.
          </li>
        )}
        {line.by && kinds[0] === 'table' && <li>A new box comes to stand on the table when it is due and the place is free. Who puts it there is not simulated.</li>}
        {kinds.includes('conveyor') && <li>A sensor stops each part where it is picked. The parts behind it close up and wait. On the way out, parts leave the cell at the end of the belt.</li>}
        {stack && <li>When the {kinds[1]} is full, {line.by ? 'the humanoid' : 'the arm'} waits while it is replaced by an empty one. Who does that is not simulated.</li>}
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
        <li>The bottleneck is found by trying: each one is made 10% quicker, and the one that brings the most extra parts is named. That is done without breakdowns.</li>
        <li>OEE is availability × performance × quality. Breakdowns, pallet changes and battery stops are losses of availability. Waiting is a loss of performance, and so are the start and the end of the shift. Scrap is a loss of quality. Waiting for something that is being repaired counts as a breakdown.</li>
        {breaks(line.faults) && (
          <li>
            A breakdown comes after a time of work, and a repair takes a time, both drawn by chance around your averages (exponential). What was going on stops, with the box in the hands, and goes on after the repair. A conveyor works all the time, the CNC machine while it cuts or moves its door, and the MiR250 while it drives. {SHIFTS} shifts are run, and you see their average.
          </li>
        )}
        <li>Not included: {breaks(line.faults) ? '' : 'breakdowns until you set them, '}breaks, tool changes, quality checks and people. This is not a safety assessment.</li>
      </ul>
    </details>
  )
}
