/** What is wrong with one moment of a plan: collisions, joint limits, feet, balance. */
import { ROBOT, STAND_HEIGHT, itemSolids, loadCorners, standSolids } from '../cell/check.ts'
import type { ArmState, Place } from '../cell/check.ts'
import { toCell } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { anyTouch, armSolids, solid } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import type { Pose } from '../kinematics/fk.ts'
import { add, quatFromAxisAngle, rotate, toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { humanoids } from '../robots/humanoids.ts'
import { models } from '../robots/models.ts'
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
/** Everything that is not the box, with the stand of the arm when there is one. In production the arm itself stands still on it. */
export const thingsOf = (items: readonly Item[], stand: Place | null, arm?: StillArm): Thing[] => [
  ...items.map((i) => thing(i.id, itemSolids(i))),
  ...(stand ? [thing(ROBOT, standSolids(stand))] : []),
  ...(stand && arm ? [thing(ARM, stillSolids(stand, arm))] : []),
]
/** An arm that does not move while the humanoid works. */
export type StillArm = Omit<ArmState, 'closed'>
/** Used in place of an item id for it. */
export const ARM = 'arm'
function stillSolids(place: Place, { model, joints, gripper, hand }: StillArm): Solid[] {
  const { links, gripper: held } = armSolids(models[model], joints, gripper ? 0 : null, hand)
  return [...links.flat(), ...held].map((s) => solid(s.points.map(([x, y, z]): Vec3 => [...toCell(place, x, y), z + STAND_HEIGHT])))
}
/** Room on the floor that the arm takes, for a way that does not lead under it. */
export const postsOf = (place: Place | null, arm?: StillArm) =>
  place && arm ? stillSolids(place, arm).flatMap((s) => (s.low![2] < TALL ? [{ x: s.center[0], y: s.center[1], radius: Math.max(...s.points.map((p) => Math.hypot(p[0] - s.center[0], p[1] - s.center[1]))) }] : [])) : []
/** Metres that nobody here is taller than. */
const TALL = 1.9
/** A box that hands may lie against, a hair smaller than it is, as while it is carried. */
export const boxThing = (item: Item): Thing => thing(item.id, [boxSolid(item.size, { pos: [item.x, item.y, item.z], quat: quatFromAxisAngle([0, 0, 1], toRad(item.turn)) })])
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
 * An empty name in `near` stands for the floor.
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
  const { hands, forearms } = handLinks(id)
  for (let i = 0; i < model.links.length; i++) {
    const above = near.has('') && hands.has(i) ? nearMargin : margin
    if (!feet.has(i) && solids.links[i].some((s) => s.center[2] - s.radius < above && s.points.some((p) => p[2] < above))) return { what: 'floor', link: i }
    for (const t of things) if (linkTouches(solids, i, t.solids, t.box, near.has(t.id) && hands.has(i) ? nearMargin : margin)) return { what: 'thing', id: t.id, link: i }
  }
  if (!load) return null
  const box = boxSolid(load.size, load.at)
  // Palms and fingers lie against the box, and the forearms run along it. Everything else keeps away from it.
  const around = boxAround([box])
  for (let i = 0; i < model.links.length; i++) if (linkTouches(solids, i, [box], around, hands.has(i) || forearms.has(i) ? 0 : SELF_MARGIN)) return { what: 'box-body', link: i }
  for (const t of things) if (anyTouch([box], t.solids, load.on === t.id || near.has(t.id) ? nearMargin : margin)) return { what: 'box-thing', id: t.id }
  if (load.on === undefined && box.points.some((p) => p[2] < margin)) return { what: 'box-floor' }
  return null
}
const NONE: ReadonlySet<string> = new Set()

const known = new Map<HumanoidId, { hands: Set<number>; forearms: Set<number> }>()
/** Both hands with everything that hangs on them, and the links between elbow and hand. */
export function handLinks(id: HumanoidId) {
  let found = known.get(id)
  if (!found) {
    const { links, palms, groups } = humanoids[id]
    const roots = palms.map((p) => p.link)
    const hands = new Set(links.flatMap((_, i) => {
      for (let k = i; k >= 0; k = links[k].parent) if (roots.includes(k)) return [i]
      return []
    }))
    // The fourth joint of an arm is the elbow, and the ones after it turn the wrist.
    const wrists = new Set(groups.arms.flatMap((arm) => arm.slice(4)))
    const forearms = new Set(links.flatMap((l, i) => (l.joint !== null && wrists.has(l.joint) && !hands.has(i) ? [i] : [])))
    known.set(id, (found = { hands, forearms }))
  }
  return found
}

const legsOf = new Map<HumanoidId, Set<number>>()
/** Everything below the hips, which moves fastest while it walks. */
export function legLinks(id: HumanoidId): Set<number> {
  let found = legsOf.get(id)
  if (!found) {
    const { links, groups } = humanoids[id]
    const joints = new Set(groups.legs.flat())
    const under = (i: number): boolean => i >= 0 && ((links[i].joint !== null && joints.has(links[i].joint!)) || under(links[i].parent))
    legsOf.set(id, (found = new Set(links.flatMap((_, i) => (under(i) ? [i] : [])))))
  }
  return found
}

/**
 * Metres that the common centre of mass of robot and box is inside the area of the feet.
 * Negative means that it would tip over. The model of Apollo is heavier than the robot is said to
 * be, and a lighter robot is pulled ahead more by the same box. So it is worked out with the
 * weight of the model and with the official one, and the worse of the two counts. With a box that
 * `maybe` still rests on something, it also has to hold without it.
 */
export function balance(id: HumanoidId, body: BodyPose, load: Held | null, maybe = false): { room: number; at: Vec3 } {
  const model = humanoids[id]
  const poses = bodyPoses(model, body)
  const own = bodyMass(model, poses)
  const area = support(model, model.soles.map((s) => frameOf(poses, s)))
  const all = [own.at]
  if (load) {
    const box = { kg: load.weight, at: add(load.at.pos, rotate(load.at.quat, [0, 0, load.size[2] / 2])) }
    if (!maybe) all.pop()
    all.push(...[own.kg, humanoidSpecs[id].weight.value].map((kg) => together([{ kg, at: own.at }, box]).at))
  }
  return all.map((at) => ({ room: inside(area, at), at })).reduce((worst, r) => (r.room < worst.room ? r : worst))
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
