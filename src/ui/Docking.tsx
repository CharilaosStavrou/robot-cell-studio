import { aimOf } from '../cell/dock.ts'
import { mirOf } from '../cell/route.ts'
import type { Point } from '../cell/route.ts'
import type { Item } from '../cell/items.ts'
import { mirSpecs } from '../robots/catalog.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'

const mm = (v: number) => `${v < 10 ? Number(v.toFixed(1)) : Math.round(v)} mm`

/** Whether the mobile robot stops exactly enough at a station for the arm to find the parts. */
export function Docking({ node, part }: { node: Point; part: Pick<Item, 'size'> | null }) {
  const { setStop, items } = useCell()
  const hand = useStudio((s) => s.hand)
  const stop = node.stop!
  const marker = stop.marker === true
  const put = (on: boolean) => {
    const { marker: _, ...rest } = stop
    setStop(node.id, { ...rest, ...(on && { marker: true }) })
  }
  const aim = part && aimOf(part, marker, hand)
  const official = (text: string) => (
    <a href={mirSpecs.dockAt.source} target="_blank" rel="noreferrer">
      {text}
    </a>
  )
  if (!mirOf(items)) return null
  return (
    <div className="docking">
      <label className="switch">
        <input type="checkbox" checked={marker} onChange={(e) => put(e.target.checked)} />
        Dock to a VL-marker
      </label>
      <p className={`note-small${aim && !aim.ok ? ' docking-off' : ''}`}>
        {marker ? (
          <>Its scanners find the plate on the floor, so it stops within {official(`±${mirSpecs.dockAt.value} mm and ±${mirSpecs.dockTurn.value}°`)}.</>
        ) : (
          <>
            Without a marker it stops within {official(`±${mirSpecs.stopX.value} mm along, ±${mirSpecs.stopAt.value} mm across and ±${mirSpecs.stopTurn.value}°`)}.
          </>
        )}
        {aim &&
          (aim.ok
            ? ` Parts can then be up to ${mm(aim.off)} away from their place. ${hand ? `The cups in the middle may be ${mm(aim.room)} off` : `The open fingers have ${mm(aim.room)} on each side`}, so the arm finds them.`
            : ` Parts can then be up to ${mm(aim.off)} away from their place, but the ${hand ? `cups in the middle may be only ${mm(aim.room)} off` : `open fingers have only ${mm(aim.room)} on each side`}. The real arm could miss them${marker ? ' and would need a camera or a holder for the parts' : '. Turn the marker on'}.`)}
      </p>
    </div>
  )
}
