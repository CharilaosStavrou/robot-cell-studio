import type { Item } from '../cell/items.ts'
import { TURN_SPEED, WALK_SPEED, humanoidCatalog } from '../robots/humanoidCatalog.ts'
import { useCell } from '../state/cell.ts'
import { NumberField } from './NumberField.tsx'

/** The walking speed, which is an assumption. */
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
        <strong>Assumption.</strong> {humanoidCatalog[me.kind].maker} gives no walking speed on its page. So {range[1]} m/s is also the most that can be set here. It gives no turning speed either. Both humanoids turn on the spot at {TURN_SPEED} degrees per second here, at every walking speed.
      </p>
    </>
  )
}
