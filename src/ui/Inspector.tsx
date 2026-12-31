import { ROBOT, STAND_HEIGHT } from '../cell/check.ts'
import { isHumanoid, isSole, itemName, kinds } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { FLOOR, TURN_STEP, supportOf } from '../cell/place.ts'
import { mirSpecs } from '../robots/catalog.ts'
import { useCell } from '../state/cell.ts'
import { PartSection } from './PartSection.tsx'
import { NumberField } from './NumberField.tsx'
import { HumanoidSpecs, SpecValue } from './SpecCard.tsx'
import { WalkSpeed } from './TeachPanel.tsx'
import { swapped } from '../cell/humanoid.ts'

/** Position, size and actions of the selected thing. */
export function Inspector() {
  const { selected, items, place, route, set, duplicate, remove } = useCell()
  const item = items.find((i) => i.id === selected)
  if (!item && selected !== ROBOT) return null
  const id = selected!
  const it = item ?? place
  const { move, turn } = useCell.getState()
  // Typed positions are meant exactly, so they do not snap.
  const put = (x: number, y: number) => {
    const { snapping } = useCell.getState()
    useCell.setState({ snapping: false })
    move(id, x, y, 0)
    useCell.setState({ snapping })
  }
  const under = item && supportOf(item, items)
  return (
    <section className="section section-item" aria-label="Selected object">
      <div className="section-head">
        <h2>{item ? itemName(item) : 'Robot stand'}</h2>
        <button className="link" onClick={() => set({ selected: null })}>
          Done
        </button>
      </div>
      <div className="fields">
        <NumberField label="X" name="X position in millimetres" className="field-x" value={it.x * 1000} min={-FLOOR * 1000} max={FLOOR * 1000} onChange={(v) => put(v / 1000, it.y)} />
        <NumberField label="Y" name="Y position in millimetres" className="field-y" value={it.y * 1000} min={-FLOOR * 1000} max={FLOOR * 1000} onChange={(v) => put(it.x, v / 1000)} />
        <NumberField label="Turn" name="Rotation in degrees" unit="°" step={TURN_STEP} value={it.turn} onChange={(v) => turn(id, v)} />
      </div>
      {item ? <Size item={item} /> : <p className="note-small">The stand is {STAND_HEIGHT * 1000} mm high. The arm moves with it.</p>}
      {item && (
        <p className="note-small">
          {under ? `Stands on ${itemName(under)}, ${Math.round(item.z * 1000)} mm above the floor.` : 'Stands on the floor.'}
          {item.kind === 'cnc' && ' A generic shape, not a real machine.'}
          {item.kind === 'battery' && ' A generic shape, not a product. In production a humanoid stands in front of it to swap or charge its battery.'}
        </p>
      )}
      {item?.kind === 'box' && <PartSection part={item} />}
      {item && isHumanoid(item.kind) && <HumanoidSection me={item as Item & { kind: 'apollo' | 'g1' }} />}
      {item?.kind === 'mir' && (
        <button className="button button-main fit-open" onClick={() => useCell.getState().openPath()}>
          {route?.points.length ? 'Show its path' : 'Draw its path'}
        </button>
      )}
      {item?.kind === 'mir' && (
        <div className="specs">
          <dl>
            <div>
              <dt>Payload</dt>
              <dd><SpecValue spec={mirSpecs.payload} /></dd>
            </div>
            <div>
              <dt>Weight</dt>
              <dd><SpecValue spec={mirSpecs.weight} /></dd>
            </div>
            <div>
              <dt>Top speed</dt>
              <dd><SpecValue spec={mirSpecs.speed} /></dd>
            </div>
            <div>
              <dt>Height</dt>
              <dd><SpecValue spec={mirSpecs.height} /></dd>
            </div>
          </dl>
          <p className="note-small spec-note">
            The 3D model is {Math.round(item.size[2] * 1000)} mm high, 3 mm more than the data sheet says. The app uses the
            model. Its source file also puts the top at 352 mm. That is the height of the older MiR100, so it is not used here.
          </p>
          <a href={mirSpecs.payload.source} target="_blank" rel="noreferrer">
            Source: Mobile Industrial Robots
          </a>
        </div>
      )}
      {item && (
        <div className="item-actions">
          {!isSole(item.kind) && (
            <button className="button" onClick={() => duplicate(id)}>
              Duplicate
            </button>
          )}
          <button className="button button-bad" onClick={() => remove(id)}>
            Delete
          </button>
        </div>
      )}
    </section>
  )
}

/** What it can do, how fast it walks, and the way to its first task. */
function HumanoidSection({ me }: { me: Item & { kind: 'apollo' | 'g1' } }) {
  const { items, setItems, openTeach, set } = useCell()
  const other = me.kind === 'apollo' ? 'g1' : 'apollo'
  return (
    <>
      <button
        className="button button-main fit-open"
        onClick={() => {
          set({ doer: 'humanoid' })
          openTeach()
        }}
      >
        Teach it a task
      </button>
      <HumanoidSpecs id={me.kind} />
      <WalkSpeed me={me} />
      <button
        className="button fit-open"
        onClick={() => {
          const next = swapped(items, other)
          setItems(next)
          set({ selected: `${other}-1` })
        }}
      >
        Use the {kinds[other].label} instead
      </button>
    </>
  )
}

function Size({ item }: { item: Item }) {
  const resize = useCell((s) => s.resize)
  const { range } = kinds[item.kind]
  if (!range) {
    return <p className="note-small">{isHumanoid(item.kind) ? 'The 3D model takes' : 'Fixed size:'} {item.size.map((v) => Math.round(v * 1000)).join(' × ')} mm{isHumanoid(item.kind) ? ' while it stands with hanging arms' : ''}.</p>
  }
  const names = ['Width', 'Depth', 'Height']
  return (
    <div className="fields fields-size">
      {names.map((name, k) =>
        range[0][k] === range[1][k] ? null : (
          <NumberField
            key={name}
            label={name}
            name={`${name} in millimetres`}
            value={item.size[k] * 1000}
            min={range[0][k] * 1000}
            max={range[1][k] * 1000}
            onChange={(v) => resize(item.id, item.size.map((s, i) => (i === k ? v / 1000 : s)) as Item['size'])}
          />
        ),
      )}
    </div>
  )
}
