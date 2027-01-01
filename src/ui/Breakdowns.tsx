/** What may break down, how often, and which shift plays. */
import { useState } from 'react'
import { FAULT_RANGE, SHIFTS, breaks, units, usualFault } from '../cell/faults.ts'
import type { Fault, Faults, Unit } from '../cell/faults.ts'
import { RANGE } from '../cell/line.ts'
import type { Line } from '../cell/line.ts'
import { clock } from '../cell/lineWords.ts'
import type { Many } from '../cell/many.ts'
import type { Broken, Run } from '../cell/production.ts'
import { useCell } from '../state/cell.ts'
import { usePlay } from '../state/play.ts'
import { NumberField } from './NumberField.tsx'
import { span } from './WalkerLine.tsx'
import './oee.css'

/** The units that this line has, with their names. */
export function unitsOf(line: Line, items: readonly { id: string; kind: string }[], robot: string): Partial<Record<Unit, string>> {
  const [from, to] = [line.from, line.to].map((id) => items.find((i) => i.id === id)?.kind)
  const belts = [from, to].filter((k) => k === 'conveyor').length
  return {
    robot,
    ...(line.machine && { machine: 'CNC machine' }),
    ...(belts > 0 && { belt: belts === 2 ? 'Conveyors, each' : 'Conveyor' }),
    ...((from === 'mir' || to === 'mir') && { mobile: 'MiR250' }),
  }
}
/** The line with another setting for one unit. Without any unit the whole word is gone. */
export function withFault(faults: Faults | undefined, unit: Unit, fault: Fault | undefined): Faults | undefined {
  const { [unit]: _, ...rest } = { seed: 1, shift: 1, ...faults }
  const next: Faults = fault ? { ...rest, [unit]: fault } : rest
  return breaks(next) ? next : undefined
}
/** One unit: a switch, and the two times once it is on. */
export function FaultFields({ name, fault, onChange }: { name: string; fault: Fault | undefined; onChange: (fault: Fault | undefined) => void }) {
  const { between, repair } = FAULT_RANGE
  return (
    <fieldset className="fault">
      <label className="switch">
        <input type="checkbox" role="switch" aria-label={`${name} can break down`} checked={fault !== undefined} onChange={(e) => onChange(e.target.checked ? { ...usualFault } : undefined)} />
        {name}
      </label>
      {fault && (
        <>
          <NumberField className="field-row" label="Work between two breakdowns" name={`${name}: hours of work between two breakdowns, on average`} value={fault.between} min={between[0]} max={between[1]} step={1} fine={0.5} digits={1} unit=" h" onChange={(v) => onChange({ ...fault, between: v })} />
          <NumberField className="field-row" label="Repair" name={`${name}: minutes of a repair, on average`} value={fault.repair} min={repair[0]} max={repair[1]} step={5} digits={1} unit=" min" onChange={(v) => onChange({ ...fault, repair: v })} />
        </>
      )}
    </fieldset>
  )
}
const short = ({ between, repair }: Fault) => `every ${Number(between.toFixed(1))} h, ${Number(repair.toFixed(1))} min`

export function Breakdowns({ line, robot }: { line: Line; robot: string }) {
  const { items, setLine } = useCell()
  const [open, setOpen] = useState(false)
  const names = unitsOf(line, items, robot)
  const { faults } = line
  const put = (next: Faults | undefined) => {
    const { faults: _, ...rest } = line
    setLine(next ? { ...rest, faults: next } : rest)
  }
  const on = units.filter((u) => names[u] && faults?.[u])
  return (
    <details className="faults" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Breakdowns and scrap <span>{on.length === 0 ? (line.scrap ? `${Number((line.scrap * 100).toFixed(1))}% scrap` : 'none') : on.length === 1 ? `${names[on[0]]} ${short(faults![on[0]]!)}` : on.map((u) => names[u]!.replace(', each', '')).join(', ')}</span>
      </summary>
      {units.map((u) => names[u] && <FaultFields key={u} name={names[u]} fault={faults?.[u]} onChange={(f) => put(withFault(faults, u, f))} />)}
      {breaks(faults) && (
        <NumberField className="field-row" label="Series of random numbers" name="Series of random numbers" value={faults.seed} min={FAULT_RANGE.seed[0]} max={FAULT_RANGE.seed[1]} step={1} digits={0} onChange={(v) => put({ ...faults, seed: Math.round(v) })} />
      )}
      <NumberField
        className="field-row" label="Scrap" name="Scrap in percent" value={(line.scrap ?? 0) * 100} min={0} max={RANGE.scrap[1] * 100} step={1} fine={0.1} digits={1} unit="%"
        onChange={(v) => {
          const { scrap: _, ...rest } = line
          setLine(v > 0 ? { ...rest, scrap: v / 100 } : rest)
        }}
      />
      <p className="note-small">
        <strong>Assumptions.</strong> No maker gives these times for a cell like this one. Only work counts: a unit that waits does not wear. Both times are averages, and single ones are drawn by chance. The same series gives the same shifts on every computer.
      </p>
    </details>
  )
}

const who: Record<Broken, string> = { arm: '', machine: 'CNC machine', from: 'Conveyor in', to: 'Conveyor out', mobile: 'MiR250' }
/** All repairs of the shift that plays, in order. */
export const repairsOf = (run: Run): { who: Broken; start: number; seconds: number }[] =>
  (Object.keys(run.downs) as Broken[]).flatMap((w) => run.downs[w].map(([a, b]) => ({ who: w, start: a, seconds: b - a }))).sort((a, b) => a.start - b.start)

/** Which of the shifts is on the timeline, and what happens in it. */
export function ShiftPick({ line, run, many, robot, what }: { line: Line; run: Run; many: Many | null; robot: string; what: string }) {
  const { setLine } = useCell()
  const seek = usePlay((s) => s.seek)
  const faults = line.faults!
  const go = (shift: number) => setLine({ ...line, faults: { ...faults, shift } })
  const repairs = repairsOf(run)
  const next = many && Array.from({ length: SHIFTS - 1 }, (_, i) => ((faults.shift + i) % SHIFTS) + 1).find((s) => many.shifts[s - 1].breakdowns > 0)
  const boxes = run.done.filter((t) => t <= run.seconds).length
  return (
    <div className="shift-pick" role="group" aria-label="The shift on the timeline">
      <button className="button" aria-label="The shift before" disabled={faults.shift <= 1} onClick={() => go(faults.shift - 1)}>
        ‹
      </button>
      <strong>
        Shift {faults.shift} of {SHIFTS}
      </strong>
      <button className="button" aria-label="The next shift" disabled={faults.shift >= SHIFTS} onClick={() => go(faults.shift + 1)}>
        ›
      </button>
      {next !== undefined && next !== null && (
        <button className="button" onClick={() => go(next)}>
          Next one with a breakdown
        </button>
      )}
      <p>
        On the timeline: {boxes} {what}, {repairs.length === 0 ? 'no breakdown' : repairs.length === 1 ? 'one breakdown' : `${repairs.length} breakdowns`}.
      </p>
      {repairs.length > 0 && (
        <ul>
          {repairs.slice(0, 6).map((r) => (
            <li key={`${r.who} ${r.start}`}>
              <button className="link" title="Show this moment" onClick={() => seek(r.start + Math.min(5, r.seconds / 2))}>
                {clock(r.start).slice(0, -3)}
              </button>
              <span>{who[r.who] || robot}</span>
              <span>{span(r.seconds)}</span>
            </li>
          ))}
          {repairs.length > 6 && <li className="more">And {repairs.length - 6} more</li>}
        </ul>
      )}
    </div>
  )
}
