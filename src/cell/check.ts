/** Finds what is wrong with a cell: things inside each other, and an arm that hits something. */
import { anyTouch, armSolids, linksTouching, linksTouchingLoad, selfHits, solid } from '../collision/arm.ts'
import type { Solid } from '../collision/arm.ts'
import { toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { GRIPPER_CLOSED, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { blocks, toCell } from './items.ts'
import type { Block, Item } from './items.ts'

/** Height of the steel stand the robot is bolted to, in metres. */
export const STAND_HEIGHT = 0.5
export const STAND_RADIUS = 0.25
export const STAND = { plate: 0.02, column: 0.114, top: 0.215 }
/** Used in place of an item id for the robot and its stand. */
export const ROBOT = 'robot'

export interface Place {
  x: number
  y: number
  turn: number
}
export interface ArmState {
  model: RobotId
  gripper: boolean
  /** Which gripper, when it is not the 2F-85. */
  hand?: Hand
  closed: boolean
  joints: number[]
}

/** Things that only touch, like a box on a table, are not inside each other. */
const TOUCH = 0.0015

const corners = ({ at, half }: Block, shrink: number): Vec3[] =>
  [-1, 1].flatMap((a) =>
    [-1, 1].flatMap((b) =>
      [-1, 1].map((c): Vec3 => [
        at[0] + a * Math.max(0.0005, half[0] - shrink),
        at[1] + b * Math.max(0.0005, half[1] - shrink),
        at[2] + c * Math.max(0.0005, half[2] - shrink),
      ]),
    ),
  )

export function itemSolids(item: Item, shrink = 0): Solid[] {
  return blocks(item).map((b) => solid(corners(b, shrink).map(([x, y, z]) => [...toCell(item, x, y), item.z + z] as Vec3)))
}

const prism = (radius: number, z0: number, z1: number): Vec3[] =>
  Array.from({ length: 24 }, (_, i) => {
    const a = (i / 12) * 2 * Math.PI
    return [radius * Math.cos(a), radius * Math.sin(a), i < 12 ? z0 : z1]
  })
/** The stand, and the foot of the arm that is bolted to it. */
const standBlocks = [
  prism(STAND_RADIUS, 0, STAND.plate),
  prism(STAND.column, STAND.plate, STAND_HEIGHT - STAND.plate),
  prism(STAND.top, STAND_HEIGHT - STAND.plate, STAND_HEIGHT),
]
const foot = prism(0.08, STAND_HEIGHT, STAND_HEIGHT + 0.08)
/** The stand in the robot base frame, whose origin is on top of it. */
const standInBase = standBlocks.map((b) => solid(b.map(([x, y, z]) => [x, y, z - STAND_HEIGHT] as Vec3)))

export const standSolids = ({ x, y }: Place) =>
  [...standBlocks, foot].map((b) => solid(b.map((p) => [p[0] + x, p[1] + y, p[2]] as Vec3)))

/** Fence panels may share a corner post, so their ends do not count against each other. */
function forPair(item: Item, other: Item | null): Solid[] {
  if (item.kind !== 'fence' || other?.kind !== 'fence') return itemSolids(item, TOUCH)
  const w = Math.max(0.02, item.size[0] - 2 * item.size[1])
  return itemSolids({ ...item, size: [w, item.size[1], item.size[2]] }, TOUCH)
}

const near = (a: Item, b: Item) =>
  Math.hypot(a.x - b.x, a.y - b.y) < (Math.hypot(a.size[0], a.size[1]) + Math.hypot(b.size[0], b.size[1])) / 2 &&
  a.z < b.z + b.size[2] &&
  b.z < a.z + a.size[2]

export const itemsOverlap = (a: Item, b: Item) => near(a, b) && anyTouch(forPair(a, b), forPair(b, a))

export function overlapsRobot(item: Item, place: Place): boolean {
  const reach = Math.hypot(item.size[0], item.size[1]) / 2 + STAND_RADIUS
  if (Math.hypot(item.x - place.x, item.y - place.y) > reach) return false
  return anyTouch(itemSolids(item, TOUCH), standSolids(place))
}

/** Pairs of ids that stand inside each other. */
export function overlaps(items: readonly Item[], place: Place): [string, string][] {
  const pairs: [string, string][] = []
  items.forEach((a, i) => {
    if (overlapsRobot(a, place)) pairs.push([ROBOT, a.id])
    for (const b of items.slice(i + 1)) if (itemsOverlap(a, b)) pairs.push([a.id, b.id])
  })
  return pairs
}

export interface ArmHits {
  /** Pairs of links that pass through each other. The gripper counts as one more link. */
  self: [number, number][]
  floor: number[]
  stand: number[]
  items: { id: string; links: number[] }[]
  /** What the part in the gripper runs into: ids of items, links of the arm, the stand or the floor. */
  load?: { items: string[]; links: number[]; stand: boolean; floor: boolean }
}

/** An item in the robot base frame, ready to be checked against many poses. */
export interface Obstacle {
  id: string
  solids: Solid[]
}
export function obstacles(place: Place, items: readonly Item[]): Obstacle[] {
  const [c, s] = [Math.cos(toRad(place.turn)), Math.sin(toRad(place.turn))]
  const toBase = ([x, y, z]: Vec3): Vec3 => {
    const [dx, dy] = [x - place.x, y - place.y]
    return [dx * c + dy * s, dy * c - dx * s, z - STAND_HEIGHT]
  }
  return items.map((item) => ({ id: item.id, solids: itemSolids(item).map((p) => solid(p.points.map(toBase))) }))
}

/** Corners of a part around its own frame: middle of its underside, slightly smaller than it is. */
export const loadCorners = (size: Item['size']): Vec3[] =>
  corners({ at: [0, 0, size[2] / 2], half: [size[0] / 2, size[1] / 2, size[2] / 2] }, TOUCH)

const under = (pieces: Solid[], margin = 0) =>
  pieces.some((p) => p.center[2] - p.radius < margin - STAND_HEIGHT && p.points.some((q) => q[2] < -STAND_HEIGHT + margin))

/**
 * Checks one pose. `grip` is the angle of the fingers, or null without a gripper, and `load`
 * the part they hold. With a `margin`, things that come this close count too. The margin does
 * not apply between parts of the arm and the stand, which are always close to each other.
 */
export function poseHits(
  robot: RobotId,
  joints: readonly number[],
  grip: number | null,
  world: readonly Obstacle[],
  load: Solid | null = null,
  margin = 0,
  hand?: Hand,
): ArmHits {
  const model = models[robot]
  const solids = armSolids(model, joints, grip, hand)
  const floor = model.links.flatMap((l, i) => (l.parent >= 0 && under(solids.links[i], margin) ? [i] : []))
  if (under(solids.gripper, margin)) floor.push(model.links.length)
  const hits: ArmHits = {
    self: selfHits(model, solids),
    floor,
    stand: linksTouching(model, solids, standInBase),
    items: world.flatMap(({ id, solids: s }) => {
      const links = linksTouching(model, solids, s, margin)
      return links.length ? [{ id, links }] : []
    }),
  }
  if (load) {
    hits.load = {
      items: world.filter((o) => anyTouch([load], o.solids, margin)).map((o) => o.id),
      links: linksTouchingLoad(model, solids, [load]),
      stand: anyTouch([load], standInBase, margin),
      floor: under([load], margin),
    }
  }
  return hits
}

export const isFree = ({ self, floor, stand, items, load }: ArmHits) =>
  !(self.length || floor.length || stand.length || items.length) &&
  !(load && (load.items.length || load.links.length || load.stand || load.floor))

/** Checks the arm in one pose against itself, the floor, its stand and every item. */
export const armHits = (arm: ArmState, place: Place, items: readonly Item[]): ArmHits =>
  poseHits(arm.model, arm.joints, arm.gripper ? (arm.closed ? GRIPPER_CLOSED : 0) : null, obstacles(place, items), null, 0, arm.hand)
