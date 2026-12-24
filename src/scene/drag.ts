/**
 * Dragging things over the floor. The 3D view and the plan both install how a screen point
 * maps to the cell, so one piece of code serves both, and the palette too.
 */
import { ROBOT } from '../cell/check.ts'
import { kinds, surfaces } from '../cell/items.ts'
import type { Kind } from '../cell/items.ts'
import { TURN_STEP, heightsAt, ridersOf } from '../cell/place.ts'
import { useCell } from '../state/cell.ts'

export interface Viewport {
  /** The point under a screen position, at a height above the floor. */
  toPlane: (clientX: number, clientY: number, z: number) => [number, number] | null
  /** Snapping distance in metres. */
  pull: () => number
}
let viewport: Viewport | null = null
export const installViewport = (v: Viewport) => {
  viewport = v
  return () => {
    if (viewport === v) viewport = null
  }
}

/** The point of the cell under a screen position, at floor level. */
export const pointAt = (clientX: number, clientY: number) => viewport?.toPlane(clientX, clientY, 0) ?? null

interface Press {
  clientX: number
  clientY: number
  pointerId: number
}

/** Follows one pointer until it is released. */
function follow(press: Press, move: (e: PointerEvent) => void, end: (e: PointerEvent) => void) {
  const onMove = (e: PointerEvent) => e.pointerId === press.pointerId && move(e)
  const onEnd = (e: PointerEvent) => {
    if (e.pointerId !== press.pointerId) return
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onEnd)
    window.removeEventListener('pointercancel', onEnd)
    end(e)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onEnd)
  window.addEventListener('pointercancel', onEnd)
}

const travelled = (a: Press, b: Press) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

/** `grabZ` is the height of the point that was pressed, so it stays under the pointer. */
export function startDrag(id: string, press: Press, grabZ = 0) {
  const { items, place, set } = useCell.getState()
  const item = items.find((i) => i.id === id)
  if (!viewport || (!item && id !== ROBOT)) return
  const start = item ?? { ...place, z: 0 }
  const from = viewport.toPlane(press.clientX, press.clientY, grabZ)
  if (!from) return
  const offset = [start.x - from[0], start.y - from[1]]
  const riders = ridersOf(id, items)
  const others = items.filter((o) => o.id !== id && !riders.has(o.id))
  // Boxes climb onto what is under the pointer: try the high places first.
  const heights =
    item && kinds[item.kind].stacks
      ? [...new Set([0, ...others.flatMap((o) => surfaces(o).map((s) => o.z + s.z))])].sort((a, b) => b - a)
      : [0]
  let moved = false
  set({ selected: id })
  follow(
    press,
    (e) => {
      if (!viewport || (!moved && travelled(press, e) < 4)) return
      if (!moved) set({ moving: id })
      moved = true
      for (const h of heights) {
        const p = viewport.toPlane(e.clientX, e.clientY, h + grabZ - start.z)
        if (!p) continue
        const [x, y] = [p[0] + offset[0], p[1] + offset[1]]
        if (h > 0 && Math.abs(heightsAt(x, y, others)[0] - h) > 0.002) continue
        useCell.getState().move(id, x, y, viewport.pull())
        return
      }
    },
    () => set({ moving: null, guides: [] }),
  )
}

/** Turns something with its round handle. */
export function startTurn(id: string, press: Press) {
  const { items, place, set } = useCell.getState()
  const thing = items.find((i) => i.id === id) ?? place
  const angle = (e: Press) => {
    const p = viewport?.toPlane(e.clientX, e.clientY, 0)
    return p ? (Math.atan2(p[1] - thing.y, p[0] - thing.x) * 180) / Math.PI : null
  }
  const first = angle(press)
  if (first === null) return
  set({ moving: id })
  follow(
    press,
    (e) => {
      const now = angle(e)
      if (now === null) return
      const { snapping, turn } = useCell.getState()
      const wanted = thing.turn + now - first
      turn(id, snapping ? Math.round(wanted / TURN_STEP) * TURN_STEP : Math.round(wanted))
    },
    () => set({ moving: null }),
  )
}

/** Drags a new item out of the palette. A press without a drag adds it at a free spot. */
export function startPalette(kind: Kind, press: Press) {
  let id: string | null = null
  const overPalette = (e: PointerEvent) =>
    document.elementFromPoint(e.clientX, e.clientY)?.closest('.palette, .panel, .header') != null
  follow(
    press,
    (e) => {
      if (id || !viewport || travelled(press, e) < 8 || overPalette(e)) return
      const p = viewport.toPlane(e.clientX, e.clientY, 0)
      if (!p) return
      id = useCell.getState().drop(kind, ...p)
      startDrag(id, e)
      useCell.getState().set({ moving: id })
    },
    (e) => {
      if (!id && e.type === 'pointerup' && travelled(press, e) < 8) useCell.getState().add(kind)
      // Dropped back where it came from: that means no.
      else if (id && overPalette(e)) useCell.getState().remove(id)
    },
  )
}

/** Drags a point of the path. */
export function startPoint(id: string, press: Press) {
  const { set } = useCell.getState()
  let moved = false
  set({ point: id })
  follow(
    press,
    (e) => {
      if (!viewport || (!moved && travelled(press, e) < 4)) return
      if (!moved) set({ moving: id })
      moved = true
      const p = viewport.toPlane(e.clientX, e.clientY, 0)
      if (p) useCell.getState().movePoint(id, ...p, viewport.pull())
    },
    () => moved && set({ moving: null }),
  )
}

/** Puts a point between two others and drags it. */
export function startMiddle(after: number, press: Press) {
  const p = viewport?.toPlane(press.clientX, press.clientY, 0)
  const id = p && useCell.getState().addPoint(...p, after)
  if (id) startPoint(id, press)
}

/** One more point at the end of the path, where the user clicked. */
export function addPointAt(x: number, y: number) {
  const id = useCell.getState().addPoint(x, y)
  if (id) useCell.getState().set({ point: id })
}
