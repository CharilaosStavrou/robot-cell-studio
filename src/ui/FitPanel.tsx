import { useEffect, useState } from 'react'
import { itemsOverlap } from '../cell/check.ts'
import { assess, placedPart, rank } from '../cell/fit.ts'
import type { Fit, Verdict } from '../cell/fit.ts'
import { itemName, surfaces, weightOf } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { checkPart, kg } from '../cell/load.ts'
import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { LoadNote } from './PartSection.tsx'

const words: Record<Verdict, string> = {
  fits: 'Fits',
  tight: 'Fits, near its limit',
  touches: 'Touches something',
  gripper: 'Gripper cannot hold it',
  no: 'Does not fit',
}

/** Tries every arm, one after the other, so that the page stays responsive. */
function useFits(part: Item | undefined, to: Item | undefined): { fits: Fit[]; busy: boolean } {
  const { items, place, task } = useCell()
  const hand = useStudio((s) => s.hand)
  const [state, setState] = useState<{ fits: Fit[]; busy: boolean }>({ fits: [], busy: false })
  const [x, y] = [task?.x ?? 0, task?.y ?? 0]
  useEffect(() => {
    if (!part || !to) return setState({ fits: [], busy: false })
    setState((s) => ({ ...s, busy: true }))
    const goal = placedPart(part, to, x, y)
    const done: Fit[] = []
    const next = () => {
      done.push(assess(robotIds[done.length], part, goal, place, items, hand))
      if (done.length < robotIds.length) timer = window.setTimeout(next)
      else setState({ fits: rank(done), busy: false })
    }
    let timer = window.setTimeout(next, 120) // wait for a drag to settle
    return () => clearTimeout(timer)
  }, [part, to, x, y, items, place, hand])
  return state
}

export function FitPanel() {
  const { items, task, picking, set, setPart, setDestination, add } = useCell()
  const hand = useStudio((s) => s.hand)
  const boxes = items.filter((i) => i.kind === 'box')
  const part = boxes.find((i) => i.id === task?.part)
  const places = items.filter((i) => i.id !== part?.id && surfaces(i).length > 0)
  const to = places.find((i) => i.id === task?.to)
  const { fits, busy } = useFits(part, to)
  const goal = part && to && placedPart(part, to, task!.x, task!.y)
  const taken = goal && items.find((i) => i.id !== part.id && i.id !== to.id && itemsOverlap(goal, i))
  // What the gripper cannot do is the same for every arm, so it is said once.
  const grip = part ? checkPart(part, 'ur5e', true, hand).problems.filter((p) => p.what.startsWith('grip')) : []
  const chooser = (label: string, kind: 'part' | 'spot', list: Item[], value: string, choose: (id: string) => void) => (
    <div className="fit-choice">
      <label>
        <span>{label}</span>
        <select value={value} onChange={(e) => e.target.value && choose(e.target.value)}>
          {!value && <option value="">Choose</option>}
          {list.map((i) => (
            <option key={i.id} value={i.id}>
              {itemName(i) + (kind === 'part' ? `, ${kg(weightOf(i))}` : '')}
            </option>
          ))}
        </select>
      </label>
      <button className="button" aria-pressed={picking === kind} onClick={() => set({ picking: picking === kind ? null : kind })}>
        {picking === kind ? 'Click it now' : 'Point at it'}
      </button>
    </div>
  )
  return (
    <section className="section section-fit" aria-label="Which robot fits?">
      <div className="section-head">
        <h2>Which robot fits?</h2>
        <button className="link" onClick={() => set({ fitOpen: false, picking: null })}>
          Done
        </button>
      </div>
      {boxes.length === 0 ? (
        <>
          <p className="blurb">Add a box first. Then say where it has to go, and every arm is checked.</p>
          <button
            className="button fit-open"
            onClick={() => {
              add('box')
              const id = useCell.getState().selected!
              set({ selected: null })
              setTimeout(() => useCell.getState().openFit(id))
            }}
          >
            Add a box
          </button>
        </>
      ) : (
        <>
          {chooser('Part', 'part', boxes, part?.id ?? '', setPart)}
          {places.length > 0 ? (
            chooser('Goes to', 'spot', places, to?.id ?? '', (id) => setDestination(id))
          ) : (
            <p className="note-small">Add a table, a conveyor or a pallet for the part to go to.</p>
          )}
          {grip.map((p) => (
            <p key={p.what} className="load-text load-red">
              {p.text}. No arm can pick this part with the gripper.
            </p>
          ))}
          {taken && <p className="load-text load-amber">{itemName(taken)} already stands at the destination.</p>}
          {to && (
            <ol className="fits" aria-busy={busy}>
              {fits.map((f) => (
                <Row key={f.robot} fit={f} />
              ))}
              {fits.length === 0 && <li className="fit-wait">Checking all six arms</li>}
            </ol>
          )}
          {to && (
            <p className="note-small">
              Best first: enough payload to spare, then the smallest arm. All arms stand where yours does, carry the {hand ? 'vacuum gripper' : '2F-85'} and
              grip from above. Only the two end poses are checked here, not the way between them.
            </p>
          )}
          <LoadNote />
        </>
      )}
    </section>
  )
}

const SIGN = { pass: '✓', warn: '!', fail: '✕' }
const SAID = { pass: 'Passed', warn: 'Take care', fail: 'Failed' }

function Row({ fit }: { fit: Fit }) {
  const { robotId, loading, selectRobot } = useStudio()
  const { name, short } = catalog[fit.robot]
  const current = (loading?.id ?? robotId) === fit.robot
  const good = fit.verdict === 'fits' || fit.verdict === 'tight'
  return (
    <li className="fit" data-verdict={fit.verdict}>
      <img src={`/thumbs/${fit.robot}.webp`} alt="" width="52" height="52" />
      <div className="fit-title">
        <strong>{short ?? name}</strong>
        <em>{words[fit.verdict]}</em>
      </div>
      {current ? (
        <span className="fit-current">In the cell</span>
      ) : (
        <button className={`button${good ? ' fit-use' : ''}`} aria-label={`Use the ${name}`} onClick={() => void selectRobot(fit.robot)}>
          Use it
        </button>
      )}
      <ul>
        {fit.reasons.map((r) => (
          <li key={r.text} data-kind={r.kind}>
            <i role="img" aria-label={SAID[r.kind]}>
              {SIGN[r.kind]}
            </i>
            {r.text}
          </li>
        ))}
      </ul>
    </li>
  )
}
