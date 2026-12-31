import type { CSSProperties } from 'react'
import { WEIGHT_RANGE, humanoidOf, kinds, makes, presetOf, presets, weightOf } from '../cell/items.ts'
import { markOf } from '../cell/marks.ts'
import type { Item } from '../cell/items.ts'
import { COMFORT, checkPart, kg } from '../cell/load.ts'
import type { PartCheck } from '../cell/load.ts'
import { catalog, handWeight } from '../robots/catalog.ts'
import type { Hand } from '../robots/models.ts'
import { humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { NumberField } from './NumberField.tsx'

/** Weight of a part, and whether the arm in the cell may carry it. */
export function PartSection({ part }: { part: Item }) {
  const { editPart, openFit } = useCell()
  const { robotId, gripper, hand, setGripper } = useStudio()
  const preset = presetOf(part)
  const weight = weightOf(part)
  const check = checkPart(part, robotId, gripper, hand)
  const items = useCell((s) => s.items)
  const me = humanoidOf(items)
  const no = me && markOf(part, items, [], 'humanoid', robotId, false)
  return (
    <div className="part">
      <h3>What is it?</h3>
      <div className="presets" role="group" aria-label="Ready-made parts">
        {makes.map((make) => {
          const p = presets[make]
          return (
            <button key={make} aria-pressed={preset === make} onClick={() => editPart(part.id, { make, weight: p.weight, size: [...p.size] })}>
              {p.label}
              <span>{kg(p.weight)}</span>
            </button>
          )
        })}
        <button
          aria-pressed={preset === null}
          onClick={(e) => e.currentTarget.closest('.part')!.querySelector<HTMLInputElement>('.field-weight input')!.focus()}
        >
          Custom
          <span>{preset === null ? kg(weight) : 'your weight'}</span>
        </button>
      </div>
      <NumberField
        label="Weight"
        name="Weight in kilograms"
        className="field-weight"
        unit=" kg"
        digits={3}
        step={0.5}
        fine={0.1}
        min={WEIGHT_RANGE[0]}
        max={WEIGHT_RANGE[1]}
        value={weight}
        onChange={(v) => editPart(part.id, { weight: v })}
      />
      <div className="load-head">
        <h3>Load on the {catalog[robotId].name}</h3>
        <strong data-ok={check.ok}>{check.ok ? 'Can be picked' : 'Not pickable'}</strong>
      </div>
      <PayloadBar check={check} weight={weight} gripper={gripper} hand={hand} />
      <p className={`load-text load-${check.level}`}>{check.text}</p>
      {check.problems
        .filter((p) => p.text !== check.text)
        .map((p) => (
          <p key={p.what} className="load-text load-red">
            {p.text}
          </p>
        ))}
      {me && (
        <p className={`load-text load-${no ? 'red' : 'green'}`}>
          {kinds[me.kind].label}: {no ? `${no.toLowerCase()}, ` : ''}
          {kg(weight, humanoidSpecs[me.kind].payload.value)} of {humanoidSpecs[me.kind].payload.value} kg
        </p>
      )}
      {!gripper && (
        <button className="link" onClick={() => setGripper(true)}>
          Put the gripper on
        </button>
      )}
      <button className={`button fit-open${check.ok ? '' : ' button-main'}`} onClick={() => openFit(part.id)}>
        Which robot fits?
      </button>
      <LoadNote />
    </div>
  )
}

/** Gripper and part on one scale, with marks at 80 % and 100 % of the rated payload. */
export function PayloadBar({ check, weight, gripper, hand: kind }: { check: PartCheck; weight: number; gripper: boolean; hand?: Hand }) {
  const { payload, load, level } = check
  if (payload === null) return null
  const full = Math.max(payload * 1.12, load)
  const hand = gripper ? handWeight(kind) : 0
  const style = {
    '--hand': `${(hand / full) * 100}%`,
    '--part': `${(weight / full) * 100}%`,
    '--soft': `${((payload * COMFORT) / full) * 100}%`,
    '--limit': `${(payload / full) * 100}%`,
  } as CSSProperties
  return (
    <div className={`payload payload-${level}`} style={style}>
      <div className="payload-bar" role="meter" aria-label="Load against rated payload" aria-valuemin={0} aria-valuemax={payload} aria-valuenow={Math.min(load, payload)} aria-valuetext={check.text}>
        {gripper && <span className="payload-hand" />}
        <span className="payload-part" />
        <i className="payload-soft" />
        <i className="payload-limit" />
      </div>
      <div className="payload-scale" aria-hidden>
        <span>Limit {kg(payload)}</span>
      </div>
      <p className="payload-key">
        {gripper && <span className="key-hand">Gripper {hand} kg</span>}
        <span className="key-part">Part {kg(weight)}</span>
      </p>
    </div>
  )
}

/** What the payload check leaves out. Shown wherever its result is. */
export const LoadNote = () => (
  <p className="note-small load-note">
    This compares rated payload only. Centre of gravity, speed and acceleration also matter, so check the payload diagram of
    the manufacturer.
  </p>
)
