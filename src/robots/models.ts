import { linkPoses, toolPoseFrom } from '../kinematics/fk.ts'
import { add, quatMul, rotate } from '../kinematics/math.ts'
import type { GripperModel, PartModel, RobotModel } from '../kinematics/model.ts'
import crx5iaData from './data/crx5ia.json'
import gripperData from './data/gripper2f85.json'
import iiwa14Data from './data/iiwa14.json'
import irb1200Data from './data/irb1200.json'
import mir250Data from './data/mir250.json'
import pandaData from './data/panda.json'
import ur10eData from './data/ur10e.json'
import ur5eData from './data/ur5e.json'

export type RobotId = 'ur5e' | 'ur10e' | 'iiwa14' | 'crx5ia' | 'panda' | 'irb1200'
/** Everything that ships as a converted 3D model. */
export type ModelId = RobotId | 'gripper2f85' | 'mir250'

export const models = {
  ur5e: ur5eData,
  ur10e: ur10eData,
  iiwa14: iiwa14Data,
  crx5ia: crx5iaData,
  panda: pandaData,
  irb1200: irb1200Data,
} as unknown as Record<RobotId, RobotModel>
export const robotIds = Object.keys(models) as RobotId[]
export const gripper = gripperData as unknown as GripperModel
export const mobile = mir250Data as unknown as PartModel
export const parts: Record<ModelId, PartModel> = { ...models, gripper2f85: gripper, mir250: mobile }

/**
 * The other gripper that an arm can carry: a generic one with suction cups. Without a word about
 * it, an arm with a gripper carries the 2F-85.
 */
export type Hand = 'vacuum'
/**
 * Its shape, drawn for this app, in metres. Width and height are from the data sheet of the VG10.
 * `plate` is where the frame begins below the flange, and `cups` where the cups begin. The cups in
 * the middle need a top of `least` by `least`. `air` is how far a cup is pressed in on a part.
 */
export const VACUUM = { half: 0.195, height: 0.105, hub: 0.045, plate: 0.035, cups: 0.072, cup: 0.015, near: 0.025, far: 0.165, least: 0.08, air: 0.003 }

/** Driver angle that closes the fingers. Zero is fully open. */
export const GRIPPER_CLOSED = 0.8
export const gripperAngles = (driver: number) => gripper.follow.map((f) => f * driver)

/** Metres between the two pads at a driver angle, measured on the model. */
export function fingerGap(driver: number): number {
  const i = gripper.links.findIndex((l) => l.name === 'right_silicone_pad')
  const { pos, quat } = linkPoses(gripper, gripperAngles(driver))[i]
  return 2 * Math.max(0, Math.min(...gripper.links[i].shapes.flat().map((p) => pos[0] + rotate(quat, p)[0])))
}
/** The driver angle at which the pads touch both sides of something this wide. */
export function gripAngle(width: number): number {
  let [open, shut] = [0, GRIPPER_CLOSED]
  for (let i = 0; i < 24; i++) {
    const mid = (open + shut) / 2
    if (fingerGap(mid) > width) open = mid
    else shut = mid
  }
  return open
}

const grip = toolPoseFrom(gripper, linkPoses(gripper, gripperAngles(0)))
const flanged = Object.fromEntries(
  robotIds.map((id) => {
    const { tool, reach } = models[id]
    return [
      id,
      {
        ...models[id],
        tool: { link: tool.link, pos: add(tool.pos, rotate(tool.quat, grip.pos)), quat: quatMul(tool.quat, grip.quat) },
        reach: { ...reach, radius: reach.gripperRadius },
      },
    ]
  }),
) as Record<RobotId, RobotModel>

/** Farthest distance from the shoulder to the middle of the cups, found as for the 2F-85. A test measures it again. */
const vacuumReach: Record<RobotId, number> = { ur5e: 1.05601, ur10e: 1.43426, iiwa14: 1.051, crx5ia: 1.10231, panda: 0.94889, irb1200: 1.08795 }
const cupped = Object.fromEntries(
  robotIds.map((id) => {
    const { tool, reach } = models[id]
    return [id, { ...models[id], tool: { ...tool, pos: add(tool.pos, rotate(tool.quat, [0, 0, VACUUM.height])) }, reach: { ...reach, radius: vacuumReach[id] } }]
  }),
) as Record<RobotId, RobotModel>

/** The arm as the solver sees it: the tool point is the flange, between the fingers, or the middle of the cups. */
export const armModel = (id: RobotId, withGripper: boolean, hand?: Hand): RobotModel => (withGripper ? (hand ? cupped : flanged)[id] : models[id])
