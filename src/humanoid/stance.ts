/** Finds a way to stand and hold something: how low, how far forward, and with which grip. */
import { add, distance, norm, quatConj, quatFromAxisAngle, quatFromMatrix, quatMul, rotate, sub } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import type { Pose } from '../kinematics/fk.ts'
import type { Pair } from '../kinematics/model.ts'
import type { Item } from '../cell/items.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { bodyMass, bodyPoses, together } from './body.ts'
import type { BodyPose } from './body.ts'
import type { Load } from './check.ts'
import { feetAt } from './gait.ts'
import type { Spot } from './gait.ts'
import { solveLimb } from './limb.ts'
import type { Limb } from './limb.ts'
import { bendFingers, chestOf, holding, limbsOf, manners, palmsAt, spread } from './plan.ts'
import type { Grip, Opening, Posture } from './plan.ts'

/** How it holds a box, before it is known where the robot stands. */
export interface Hold {
  /** Which side of the box lies between the palms: its width (0) or its depth (1). */
  across: 0 | 1
  /** Which way the robot faces, seen from the box, in radians. */
  facing: number
  /** How far the fingers point down, in radians. */
  down: number
  grip: Grip
}

/**
 * Ways to take a box of this size between both palms: across its width or depth, from either side,
 * with the fingers more or less down. `high` is how far up on the box the palms are, from 0 to 1.
 */
export function holdsOf(size: Item['size'], downs: readonly number[], high = 0.5): Hold[] {
  return downs.flatMap((down) =>
    ([0, 1] as const).flatMap((across) =>
      [0, 1].map((flip): Hold => {
        // The palms lie left and right of where the robot faces.
        const facing = (across === 0 ? Math.PI / 2 : 0) + flip * Math.PI
        const turn = quatFromAxisAngle([0, 0, 1], facing)
        const palms = [1, -1].map((side): Pose => {
          const z: Vec3 = [0, -side, 0]
          const x: Vec3 = [Math.cos(down), 0, -Math.sin(down)]
          const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
          return { pos: rotate(turn, [0, (side * size[across]) / 2, size[2] * high]), quat: quatMul(turn, quatFromMatrix(x, y, z)) }
        }) as Pair<Pose>
        return { across, facing, down, grip: { palms } }
      }),
    ),
  )
}

export interface Stance {
  posture: Posture
  body: BodyPose
  arms: Pair<number[]>
  /** What is missing between palms, soles and where they should be. */
  off: number
}

/**
 * The body at a spot with both palms on a box, or with given arm angles. The pelvis moves back or
 * ahead from `guess` until the common centre of mass is over the middle of the feet, unless it
 * has to stay `still`.
 */
export function standAt(
  id: HumanoidId, spot: Spot, lean: { drop: number; pelvis: number; waist: number; head: number },
  hands: { grip: Grip; box: Pose; open?: Opening } | { angles: Pair<number[]> }, load: Load | null, guess = 0, still = false,
): Stance {
  const model = humanoids[id]
  const manner = manners[id]
  const { legs, arms } = limbsOf(id)
  const feet = feetAt(spot, manner.stride.half)
  const face = quatFromAxisAngle([0, 0, 1], spot.a)
  const [c, s] = [Math.cos(spot.a), Math.sin(spot.a)]
  const near = holding(id)
  let ahead = guess
  let shift = 0
  let out: Stance | null = null
  for (let round = 0; round < 8; round++) {
    const root: Pose = {
      pos: [spot.x + c * ahead, spot.y + s * ahead, manner.hip - lean.drop],
      quat: quatMul(face, quatFromAxisAngle([0, 1, 0], lean.pelvis)),
    }
    const q = model.ready.slice()
    spread(model, model.groups.waist, [0, 0, lean.waist], q)
    spread(model, model.groups.neck, [0, 0, lean.head], q)
    const chest = chestOf(model, { root, waist: [0, 0, lean.waist] })
    const palms = 'grip' in hands ? palmsAt(hands.grip, hands.box, hands.open) : null
    if (palms && arms.some((arm, side) => tooFar(id, arm, chest, palms[side], round && shift < 0.02 ? 0.02 : 0.1))) return { posture: [ahead, lean.drop, lean.pelvis, lean.waist, lean.head, 0], body: { root, q }, arms: near, off: 1 }
    let off = 0
    legs.forEach((leg, side) => {
      const foot = feet[side]
      const sole = { pos: [foot.x, foot.y, 0] as Vec3, quat: quatFromAxisAngle([0, 0, 1], foot.a) }
      const r = solveLimb(model, leg, root, sole, side ? manner.bent.map((v, i) => v * manner.mirrorLeg[i]) : manner.bent)
      leg.joints.forEach((j, i) => (q[j] = r.q[i]))
      off = Math.max(off, r.off)
    })
    if (off > 0.15) return { posture: [ahead, lean.drop, lean.pelvis, lean.waist, lean.head, 0], body: { root, q }, arms: near, off }
    // The arms weigh little, so while the pelvis still looks for its place, how they were is close enough.
    const settled = still || round === 0 || shift < 0.004
    const own = arms.map((arm, side) => {
      if (!palms) return (hands as { angles: Pair<number[]> }).angles[side]
      if (!settled && out) return out.arms[side]
      const r = solveLimb(model, arm, chest, palms[side], near[side])
      off = Math.max(off, r.off)
      return r.q
    }) as Pair<number[]>
    arms.forEach((arm, side) => arm.joints.forEach((j, i) => (q[j] = own[side][i])))
    bendFingers(model, q, palms && !(hands as { open?: Opening }).open ? 1 : 0)
    const body = { root, q }
    out = { posture: [ahead, lean.drop, lean.pelvis, lean.waist, lean.head, 0], body, arms: own, off }
    const mass = bodyMass(model, bodyPoses(model, body))
    const offMiddle = (at: Vec3) => (at[0] - spot.x) * c + (at[1] - spot.y) * s
    const both = load ? together([mass, { kg: load.weight, at: add(load.at.pos, rotate(load.at.quat, [0, 0, load.size[2] / 2])) }]) : mass
    // While the box still rests on something, its weight comes and goes. The middle of both is safest.
    const error = load?.on === undefined ? offMiddle(both.at) : (offMiddle(both.at) + offMiddle(mass.at)) / 2
    // Far out of reach stays out of reach, wherever the pelvis goes. So does what the rest of its way cannot make up for.
    if (still || (settled && (Math.abs(error) < 0.0005 || off > 0.01 + 4 * Math.abs(error))) || off > 0.15) break
    shift = Math.abs(error)
    ahead -= error
  }
  return out!
}

/** Is a palm farther from the shoulder than a straight arm is long? Leaves some room, because the pelvis may still move. */
const lengths = new Map<Limb, number>()
function tooFar(id: HumanoidId, arm: Limb, chest: Pose, palm: Pose, room: number): boolean {
  const { links } = humanoids[id]
  let long = lengths.get(arm)
  if (long === undefined) lengths.set(arm, (long = arm.links.slice(1).reduce((sum, l) => sum + norm(links[l].pos), norm(arm.end.pos))))
  return distance(add(chest.pos, rotate(chest.quat, links[arm.links[0]].pos)), palm.pos) > long + room
}

/** A box pose seen from a spot on the floor, and back. */
export const fromSpot = (spot: Spot, { pos, quat }: Pose): Pose => {
  const back = quatConj(quatFromAxisAngle([0, 0, 1], spot.a))
  return { pos: rotate(back, sub(pos, [spot.x, spot.y, 0])), quat: quatMul(back, quat) }
}
