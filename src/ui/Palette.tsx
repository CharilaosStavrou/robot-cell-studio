import { kindIds, kinds } from '../cell/items.ts'
import { startPalette } from '../scene/drag.ts'
import { useCell } from '../state/cell.ts'
import { KindIcon } from './KindIcon.tsx'

/** Things to add: drag one into the cell, or click to have it placed at a free spot. */
export function Palette() {
  const add = useCell((s) => s.add)
  return (
    <div className="palette" role="group" aria-label="Add to the cell">
      {kindIds.map((kind) => (
        <button
          key={kind}
          title={kinds[kind].hint}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.releasePointerCapture?.(e.pointerId)
            startPalette(kind, e.nativeEvent)
          }}
          // A pointer is handled above; this is the keyboard.
          onClick={(e) => e.detail === 0 && add(kind)}
        >
          <KindIcon kind={kind} />
          <span>{kinds[kind].short ?? kinds[kind].label}</span>
        </button>
      ))}
    </div>
  )
}
