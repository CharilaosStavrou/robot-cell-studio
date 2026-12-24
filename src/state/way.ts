/** What the 3D view and the plan draw of the path of the mobile robot. */
import { useMemo } from 'react'
import type { Item } from '../cell/items.ts'
import { mirOf, nodesOf } from '../cell/route.ts'
import type { Point } from '../cell/route.ts'
import { useCell } from './cell.ts'
import { usePlay } from './play.ts'

type XY = [number, number]
export interface Way {
  mir: Item
  nodes: Point[]
  /** The line the robot really drives, or straight lines while there is no plan. */
  line: XY[]
  planned: boolean
  /** The stretch that is blocked. */
  blocked: XY[] | null
  /** Where the robot would touch something. */
  bump: Item | null
  /** A free way the app suggests. */
  offer: XY[] | null
}

export function useWay(): Way | null {
  const items = useCell((s) => s.items)
  const route = useCell((s) => s.route)
  const open = useCell((s) => s.teachOpen)
  const { plan, failure, fixes, outdated } = usePlay()
  return useMemo(() => {
    const mir = mirOf(items)
    if (!open || !mir || (!route?.points.length && !route?.start)) return null
    const nodes = nodesOf(mir, route)
    const xy = (p: { x: number; y: number }): XY => [p.x, p.y]
    const trip = outdated ? undefined : plan?.mir
    const poses = trip?.stretches.flatMap((s) => (s.kind === 'drive' ? s.poses! : [])) ?? []
    const bad = !outdated && failure?.cause === 'drive' ? failure : null
    const offer = bad && fixes?.find((f) => f.kind === 'route')
    return {
      mir,
      nodes,
      line: poses.length ? thin(poses.map(xy)) : nodes.map(xy),
      planned: poses.length > 0,
      blocked: bad?.bump && nodes[bad.after! + 1] ? [xy(nodes[bad.after!]), xy(nodes[bad.after! + 1])] : null,
      bump: bad?.bump ? { ...mir, ...bad.bump } : null,
      offer: offer ? nodesOf(mir, offer.route).map(xy) : null,
    }
  }, [items, route, open, plan, failure, fixes, outdated])
}

/** Leaves out points closer than 2 cm to the one before. */
function thin(line: XY[]): XY[] {
  return line.filter((p, i) => {
    if (i === 0 || i === line.length - 1) return true
    const q = line[i - 1]
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.004
  })
}

/** The spots halfway between two points, where a new one can be pulled out. */
export const middles = (nodes: readonly Point[]) =>
  nodes.slice(1).flatMap((b, i) => {
    const a = nodes[i]
    return Math.hypot(b.x - a.x, b.y - a.y) > 0.5 ? [{ after: i, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }] : []
  })
