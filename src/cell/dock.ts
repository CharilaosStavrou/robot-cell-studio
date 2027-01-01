/**
 * Docking to a VL-marker: a small plate that the scanners of the mobile robot recognise. With
 * one, it stops within millimetres; without, within centimetres. Both values are official. How
 * big the plate is and how slowly the robot comes in is not on that page, so that is assumed.
 */
import { gripperSpecs, mirSpecs } from '../robots/catalog.ts'
import { gripSides } from './fit.ts'
import { itemsOverlap } from './check.ts'
import type { Item } from './items.ts'
import type { Point } from './route.ts'
import { VACUUM } from '../robots/models.ts'
import type { Hand } from '../robots/models.ts'

export const DOCK = {
  /** Metres from the robot to the marker, and the size of the plate. */
  away: 0.22,
  size: [0.03, 0.36, 0.26] as [number, number, number],
  /** The last metres are driven at this speed. */
  length: 0.5,
  speed: 0.15,
}

const PREFIX = 'marker-'
export const isMarker = (id: string) => id.startsWith(PREFIX)

/** The markers of a path, as things that stand on the floor. Each stands where it is not in the way. */
export function markersOf(nodes: readonly Point[], mir: Item, items: readonly Item[] = []): Item[] {
  return nodes.flatMap((n, i): Item[] => {
    if (!n.stop?.marker) return []
    const apart = (p: Point) => Math.hypot(p.x - n.x, p.y - n.y) > 0.01
    const [before, after] = [nodes.slice(0, i).findLast(apart), nodes.slice(i + 1).find(apart)]
    const way = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.atan2(b.y - a.y, b.x - a.x)
    const heading = before ? way(before, n) : (mir.turn * Math.PI) / 180
    const next = after ? way(n, after) - heading : Math.PI
    const bend = Math.atan2(Math.sin(next), Math.cos(next))
    // In front of the robot, unless it drives on that way. Then on the side it does not turn to.
    const side = bend > 0 ? -Math.PI / 2 : Math.PI / 2
    const sides = Math.abs(bend) > 1.3 ? [0, side, -side] : [side, -side]
    const spots = sides.map((a): Item => {
      const far = (a === 0 ? mir.size[0] : mir.size[1]) / 2 + DOCK.away + DOCK.size[0] / 2
      const at = heading + a
      return { id: PREFIX + n.id, kind: 'box', x: n.x + Math.cos(at) * far, y: n.y + Math.sin(at) * far, z: 0, turn: (at * 180) / Math.PI, size: DOCK.size }
    })
    return [spots.find((s) => !items.some((o) => o.id !== mir.id && itemsOverlap(s, o))) ?? spots[0]]
  })
}

/** Metres from the middle of the robot to the edge of its top, where a wrong angle counts most. */
const EDGE = 0.4
export interface Aim {
  marker: boolean
  /** Millimetres a part may be away from where the arm expects it, and the room beside it between the open fingers. For cups, how far they may be off its middle. */
  off: number
  room: number
  ok: boolean
}
/** Does the arm still find the parts when the mobile robot stops as far off as it may? */
export function aimOf(part: Pick<Item, 'size'>, marker: boolean, hand?: Hand): Aim {
  const { dockAt, dockTurn, stopAt, stopTurn, stopX } = mirSpecs
  const [far, turn] = marker ? [dockAt.value, dockTurn.value] : [Math.max(stopAt.value, stopX.value), stopTurn.value]
  const off = far + Math.sin((turn * Math.PI) / 180) * EDGE * 1000
  const narrow = part.size[gripSides(part)[0]] * 1000
  const room = (hand ? narrow - VACUUM.least * 1000 : gripperSpecs.stroke.value - narrow) / 2
  return { marker, off, room, ok: off <= room }
}
