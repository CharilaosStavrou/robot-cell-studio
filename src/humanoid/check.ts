/** What is wrong with one moment of a plan: collisions, joint limits, feet, balance. */
import { ROBOT, itemSolids, loadCorners, standSolids } from '../cell/check.ts'
import type { Place } from '../cell/check.ts'
import type { Item } from '../cell/items.ts'
import { anyTouch, solid } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import type { Pose } from '../kinematics/fk.ts'
import { add, rotate } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyMass, bodyPoses, frameOf, inside, support, together } from './body.ts'
import type { BodyPose } from './body.ts'
import { SELF_MARGIN, bodySolids, boxAround, linkTouches, selfTouch } from './touch.ts'

/** Distance kept to everything on the way, as for the arms. */
export const CLEARANCE = 0.01
/** The common centre of mass has to stay this far inside the area of the feet while it stands and lifts, in metres. */
export const BALANCE = 0.01

/** Something in the cell that stands still. */
export interface Thing {
  id: string
  solids: Solid[]
  box: { low: Vec3; high: Vec3 }
}
const thing = (id: string, solids: Solid[]): Thing => ({ id, solids, box: boxAround(solids) })
/** Everything that is not the box, with the stand of the arm when there is one. */
export const thingsOf = (items: readonly Item[], stand: Place | null): Thing[] => [
  ...items.map((i) => thing(i.id, itemSolids(i))),
  ...(stand ? [thing(ROBOT, standSolids(stand))] : []),
]
export const boxSolid = (size: Item['size'], { pos, quat }: Pose): Solid => solid(loadCorners(size).map((c) => add(pos, rotate(quat, c))))

export type Hit =
  | { what: 'self'; links: [number, number] }
  | { what: 'floor'; link: number }
  | { what: 'thing'; id: string; link: number }
  | { what: 'box-thing'; id: string }
  | { what: 'box-body'; link: number }
  | { what: 'box-floor' }

export interface Held {
  size: Item['size']
  weight: number
  at: Pose
}
export interface Load extends Held {
  /** What it stands on or comes to stand on, which it may touch. */
  on?: string
}

/**
 * The first thing that touches or comes too close. `margin` is kept to things in the cell. Only
 * the hands and the box may come closer to the things in `near`, for the last centimetres at a table.
 */
export function firstHit(
  id: HumanoidId, body: BodyPose, things: readonly Thing[], load: Load | null, margin = CLEARANCE, near: ReadonlySet<string> = NONE, nearMargin = 0,
): Hit | null {
  const model = humanoids[id]
  const poses = bodyPoses(model, body)
  const solids = bodySolids(model, poses)
  const [self] = selfTouch(model, solids)
  if (self) return { what: 'self', links: self }
  const feet = new Set(model.soles.map((s) => s.link))
  const hands = new Set(handLinks(id))
  for (let i = 0; i < model.links.length; i++) {
    if (!feet.has(i) && solids.links[i].some((s) => s.center[2] - s.radius < margin && s.points.some((p) => p[2] < margin))) return { what: 'floor', link: i }
    for (const t of things) if (linkTouches(solids, i, t.solids, t.box, near.has(t.id) && hands.has(i) ? nearMargin : margin)) return { what: 'thing', id: t.id, link: i }
  }
  if (!load) return null
  const box = boxSolid(load.size, load.at)
  // Palms and fingers lie against the box. Everything else keeps away from it.
  const around = boxAround([box])
  for (let i = 0; i < model.links.length; i++) if (linkTouches(solids, i, [box], around, hands.has(i) ? 0 : SELF_MARGIN)) return { what: 'box-body', link: i }
  for (const t of things) if (anyTouch([box], t.solids, load.on === t.id || near.has(t.id) ? nearMargin : margin)) return { what: 'box-thing', id: t.id }
  if (load.on === undefined && box.points.some((p) => p[2] < margin)) return { what: 'box-floor' }
  return null
}
const NONE: ReadonlySet<string> = new Set()

const known = new Map<HumanoidId, number[]>()
/** The hand and everything that hangs on it, on both sides. */
export function handLinks(id: HumanoidId): number[] {
  let found = known.get(id)
  if (!found) {
    const { links, palms } = humanoids[id]
    const roots = palms.map((p) => p.link)
    found = links.flatMap((_, i) => {
      for (let k = i; k >= 0; k = links[k].parent) if (roots.includes(k)) return [i]
      return []
    })
    known.set(id, found)
  }
  return found
}

/**
 * Metres that the common centre of mass of robot and box is inside the area of the feet.
 * Negative means that it would tip over. With a box that still rests on something, the worse of
 * both counts: with its weight and without.
 */
export function balance(id: HumanoidId, body: BodyPose, load: Held | null, maybe = false): { room: number; at: Vec3 } {
  const model = humanoids[id]
  const poses = bodyPoses(model, body)
  const own = bodyMass(model, poses)
  const area = support(model, model.soles.map((s) => frameOf(poses, s)))
  const roomAt = (at: Vec3) => ({ room: inside(area, at), at })
  const alone = roomAt(own.at)
  if (!load) return alone
  const both = roomAt(together([own, { kg: load.weight, at: add(load.at.pos, [0, 0, load.size[2] / 2]) }]).at)
  return maybe && alone.room < both.room ? alone : both
}

/** How far the nearest joint is from its limit, in radians, and which one it is. */
export function limitRoom(id: HumanoidId, q: readonly number[]): { room: number; joint: number } {
  const { joints } = humanoids[id]
  let best = { room: Infinity, joint: -1 }
  joints.forEach(({ min, max }, joint) => {
    const room = Math.min(q[joint] - min, max - q[joint])
    if (room < best.room) best = { room, joint }
  })
  return best
}
