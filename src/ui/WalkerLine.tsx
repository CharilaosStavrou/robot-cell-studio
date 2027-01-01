/** What the production panel shows only for a humanoid: who does the line, its battery, and how that is worked out. */
import { useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { itemsOverlap, overlapsRobot } from '../cell/check.ts'
import { swapped } from '../cell/humanoid.ts'
import { HUMANOIDS, humanoidOf, itemName, kinds, newItem, toCell } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { guessStack, powerOf } from '../cell/line.ts'
import type { Line } from '../cell/line.ts'
import { freeSpot } from '../cell/place.ts'
import { POWER_RANGE, leastCharge } from '../cell/power.ts'
import type { Power } from '../cell/power.ts'
import { batteryAt, shareOf } from '../cell/production.ts'
import type { Run, Why } from '../cell/production.ts'
import type { Result } from '../cell/runLine.ts'
import { HONEST, TURN_SPEED, WALK_SPEED, g1Battery, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { useCell } from '../state/cell.ts'
import { useLine } from '../state/line.ts'
import { usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { catalog } from '../robots/catalog.ts'
import { NumberField } from './NumberField.tsx'

/** Changes cell and line together, as one undo step. */
function change(patch: { items?: Item[]; line?: Line }) {
  useCell.getState().commit()
  useCell.setState(patch)
  useCell.getState().commit()
}
export const span = (seconds: number) => {
  const m = Math.round(seconds / 60)
  if (seconds < 90) return `${Math.round(seconds)} s`
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
const short = (kind: HumanoidId) => kinds[kind].short ?? kinds[kind].label

/** A place for a humanoid at the end where the boxes come out, looking at them. */
function comesIn(kind: HumanoidId, line: Line, items: readonly Item[]): Item[] {
  const { place } = useCell.getState()
  if (humanoidOf(items)) return swapped(items, kind)
  const from = items.find((i) => i.id === line.from)
  const [x, y] = from ? toCell(from, from.size[0] / 2 + 1.1, 0) : [place.x + 1.8, place.y]
  const me = { ...newItem(kind, items, x, y), turn: from ? from.turn + 180 : 0 }
  return [...items, freeSpot(me, items, (c) => !overlapsRobot(c, place) && !items.some((o) => itemsOverlap(c, o)))]
}

/** The arm, or one of the two humanoids. */
export function Who({ line }: { line: Line }) {
  const items = useCell((s) => s.items)
  const arm = useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
  const me = humanoidOf(items)
  const to = items.find((i) => i.id === line.to)
  const stacked = (next: Line) => (to && (to.kind === 'pallet' || to.kind === 'table') ? { ...next, stack: guessStack(next.part, to, next.by) } : next)
  const choose = (kind: HumanoidId) => {
    if (line.by && me?.kind === kind) return
    const next: Line = { ...line, by: 'humanoid' }
    change({ items: comesIn(kind, line, items), line: line.by ? next : stacked(next) })
  }
  return (
    <div className="doer line-who">
      <span id="line-who">Who does it</span>
      <div className="segmented" role="group" aria-labelledby="line-who">
        <button
          aria-pressed={!line.by}
          onClick={() => {
            const { by: _, ...rest } = line
            if (line.by) change({ line: stacked(rest) })
          }}
        >
          {arm}
        </button>
        {HUMANOIDS.map((k) => (
          <button key={k} aria-pressed={Boolean(line.by) && me?.kind === k} onClick={() => choose(k)}>
            {short(k)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Offered when there is no station: a place that has been checked, with a way there and back. */
export function NoStation({ result }: { result: Result }) {
  const items = useCell((s) => s.items)
  const offer = useLine((s) => s.kit?.walker?.offer ?? null)
  const me = humanoidOf(items)
  if (!me || items.some((i) => i.kind === 'battery')) return null
  const { duty, line } = result
  const name = itemName(me)
  return (
    <div className="trouble line-station" role="status">
      <strong>There is no battery station</strong>
      <p>
        {duty?.stopped != null
          ? `${name} stops after ${span(duty.stopped)}, when its battery is down to ${Math.round(powerOf(line).low * 100)}%. The rest of the shift is lost.`
          : `The battery of ${name} lasts for this run. A longer one needs a station.`}
      </p>
      {offer ? (
        <ul>
          <li>
            <span>There is a free place near the boxes, with a planned way there and back.</span>
            <button className="button" onClick={() => change({ items: [...items, offer] })}>
              Add a battery station
            </button>
          </li>
        </ul>
      ) : (
        <p>No free place with a way to it was found near the boxes. Drag a battery station into the cell where there is about one metre of free floor in front of it.</p>
      )}
    </div>
  )
}

/** What the waiting is made of, and what the time at the station is made of, so that the sums can be followed. */
export function WaitsFor({ run }: { run: Run }) {
  const time = (...whys: Why[]) => shareOf(run.arm, run.seconds, ...whys) * run.seconds
  const list = (parts: [string, number][]) => parts.filter(([, s]) => s >= 1).map(([what, s]) => `${span(s)} ${what}`).join(', ')
  const waits = list([['for boxes', time('part')], ['for an empty pallet or table', time('pallet')], ['for a free place on the belt', time('place')]])
  const lost = list([['of walking there and back', time('toStation', 'fromStation')], ['for swaps', time('swap')], ['charging', time('charging')], ['for a spare battery that is not charged yet', time('spare')], ['standing with a low battery', time('empty')]])
  return (
    <p className="note-small">
      {waits && `Waiting: ${waits}. `}
      {lost && `Battery: ${lost}.`}
    </p>
  )
}

const W = 276
const H = 92
const [LEFT, RIGHT, TOP, FLOOR] = [30, 4, 6, 74]
/** How full the battery is over the shift. A press on it shows that moment in the cell. */
export function BatteryCurve({ run, result }: { run: Run; result: Result }) {
  const time = usePlay((s) => (s.mode === 'off' ? null : s.time))
  const seek = usePlay((s) => s.seek)
  const box = useRef<SVGSVGElement>(null)
  const [over, setOver] = useState<number | null>(null)
  const { seconds } = run
  const { low } = powerOf(result.line)
  const x = (t: number) => LEFT + (Math.min(t, seconds) / seconds) * (W - LEFT - RIGHT)
  const y = (v: number) => TOP + (1 - v) * (FLOOR - TOP)
  const points = [...run.battery.filter(([t]) => t < seconds), [seconds, batteryAt(run, seconds)] as [number, number]]
  const line = points.map(([t, v]) => `${x(t).toFixed(1)} ${y(v).toFixed(1)}`)
  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return Math.min(seconds, Math.max(0, ((((e.clientX - r.left) / r.width) * W - LEFT) / (W - LEFT - RIGHT)) * seconds))
  }
  const hours = seconds / 3600
  const every = [0.25, 0.5, 1, 2, 4, 6].find((n) => hours / n <= 5) ?? 6
  const ticks = Array.from({ length: Math.floor(hours / every + 1e-9) + 1 }, (_, i) => i * every)
  const shown = over ?? time
  const level = shown === null ? null : batteryAt(run, shown)
  const duty = result.duty!
  return (
    <div className="battery">
      <div className="use-head">
        <strong>Battery over the shift</strong>
        <span>{shown === null ? `${Math.round(duty.end * 100)}% at the end, lowest ${Math.round(duty.lowest * 100)}%` : `${Math.round(level! * 100)}% after ${span(shown)}`}</span>
      </div>
      <svg
        ref={box}
        className="curve"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Battery level over ${span(seconds)}. It starts full, goes to the station ${duty.stops} ${duty.stops === 1 ? 'time' : 'times'}, is at ${Math.round(duty.lowest * 100)}% at its lowest and at ${Math.round(duty.end * 100)}% at the end.`}
        onPointerMove={(e) => setOver(at(e))}
        onPointerLeave={() => setOver(null)}
        onPointerDown={(e) => seek(at(e))}
      >
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line className="curve-grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} />
            <text x={LEFT - 6} y={y(v) + 4} textAnchor="end">{`${v * 100}%`}</text>
          </g>
        ))}
        {ticks.map((h) => (
          <text key={h} x={x(h * 3600)} y={H - 4} textAnchor={h === 0 ? 'start' : x(h * 3600) > W - 14 ? 'end' : 'middle'}>{`${h} h`}</text>
        ))}
        <path className="curve-area" d={`M${line.join('L')}L${x(seconds)} ${y(0)}L${LEFT} ${y(0)}Z`} />
        <line className="curve-low" x1={LEFT} x2={W - RIGHT} y1={y(low)} y2={y(low)} />
        <path className="curve-line" d={`M${line.join('L')}`} />
        {shown !== null && (
          <>
            <line className="curve-now" x1={x(shown)} x2={x(shown)} y1={TOP} y2={FLOOR} />
            <circle className="curve-dot" cx={x(shown)} cy={y(level!)} r={4} />
          </>
        )}
      </svg>
      <p className={`note-small${duty.flat !== null ? ' line-bad' : ''}`}>
        {duty.flat !== null
          ? `The battery would be empty after ${span(duty.flat)}, before it is at the station. Let it go earlier, or move the station closer.`
          : `Dashed: at ${Math.round(low * 100)}% it goes to the station${duty.stops ? `, ${duty.stops === 1 ? 'once' : `${duty.stops} times`} in this shift` : ''}.${duty.waited > 1 ? ` It waits there for ${span(duty.waited)} in all, because no spare battery is charged yet.` : ''}`}
      </p>
      {run.stops.length > 0 && (
        <details className="stops">
          <summary>Every stop in numbers</summary>
          <table className="compare">
            <thead>
              <tr>
                <th scope="col">Goes after</th>
                <th scope="col">Battery</th>
                <th scope="col">Away</th>
              </tr>
            </thead>
            <tbody>
              {run.stops.map((s) => (
                <tr key={s.go}>
                  <th scope="row">{span(s.go)}</th>
                  <td>{Math.round(batteryAt(run, s.there) * 100)}%</td>
                  <td>{span(s.back - s.go)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  )
}

/** When it goes to the station and what happens there. */
export function PowerSetup({ line }: { line: Line }) {
  const { items, setLine } = useCell()
  const me = humanoidOf(items)
  if (!me) return null
  const power = powerOf(line)
  const put = (patch: Partial<Power>) => setLine({ ...line, power: { ...power, ...patch } })
  const { low, swap, charge, count } = POWER_RANGE
  const least = leastCharge[me.kind]
  const row = (label: string, value: number, [min, max]: readonly [number, number], step: number, digits: number, unit: string, set: (v: number) => void) => (
    <NumberField className="field-row" name={label} label={label} value={value} min={min} max={max} step={step} digits={digits} unit={unit} onChange={set} />
  )
  return (
    <fieldset className="power">
      <legend>Battery of {itemName(me)}</legend>
      <div className="doer">
        <span id="at-station">At the station</span>
        <div className="segmented" role="group" aria-labelledby="at-station">
          <button aria-pressed={power.way === 'swap'} onClick={() => put({ way: 'swap' })}>
            Swap
          </button>
          <button aria-pressed={power.way === 'charge'} onClick={() => put({ way: 'charge' })}>
            Charge
          </button>
        </div>
      </div>
      {row('Goes there at', power.low * 100, [low[0] * 100, low[1] * 100], 5, 0, '%', (v) => put({ low: v / 100 }))}
      {power.way === 'swap' && row('Time for a swap', power.swap, swap, 10, 0, ' s', (v) => put({ swap: v }))}
      {power.way === 'swap' && row('Batteries, with the one in it', power.count, count, 1, 0, '', (v) => put({ count: Math.round(v) }))}
      {row('Charging, empty to full', Math.max(least, power.charge), [Math.max(least, charge[0]), charge[1]], 0.25, 2, ' h', (v) => put({ charge: v }))}
      <p className="note-small">
        <strong>Assumptions.</strong> {humanoidCatalog[me.kind].maker} gives no time for a swap or for charging.
        {me.kind === 'g1' && ` Its charger gives ${g1Battery.charger.value} A for ${g1Battery.holds.value} Ah, so charging takes at least ${least} h.`}
      </p>
    </fieldset>
  )
}

/** For the list of how it is worked out. */
export function WalkerMethod({ line }: { line: Line }) {
  const me = useCell((s) => humanoidOf(s.items))
  if (!me) return null
  const name = itemName(me)
  const { battery } = humanoidSpecs[me.kind]
  const { maker } = humanoidCatalog[me.kind]
  return (
    <>
      <li>{name} waits at one spot in front of the boxes. From there every way to a place and back is planned once, footstep by footstep, and checked for collisions and joint limits. The run then puts these times in order for the whole shift.</li>
      <li>
        Battery: {battery.value} h, from{' '}
        <a href={battery.source} target="_blank" rel="noreferrer">
          {maker}
        </a>
        , without test conditions. Assumed: it goes down evenly while the robot is on, whatever it does. A battery that is not empty needs its share of the charging time.
      </li>
      <li>It finishes the box in its hands before it goes to the station. {powerOf(line).way === 'swap' ? 'A spare battery can be used once it is charged again, and each has a charger of its own. ' : ''}Who or what changes the battery is not simulated.</li>
      <li>
        Walking speed: {me.pace ?? WALK_SPEED.usual} m/s. Turning on the spot: {TURN_SPEED} degrees per second, the same for Apollo and the G1. Both are assumptions, because no maker gives them. {HONEST.walk} {HONEST.grip}
      </li>
      <li>The arm in the cell stands still meanwhile.</li>
    </>
  )
}
