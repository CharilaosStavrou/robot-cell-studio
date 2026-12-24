import type { RobotModel } from '../kinematics/model.ts'
import crx5ia from './data/crx5ia.json'
import iiwa14 from './data/iiwa14.json'
import ur5e from './data/ur5e.json'

export type RobotId = 'ur5e' | 'iiwa14' | 'crx5ia'

export const models = { ur5e, iiwa14, crx5ia } as unknown as Record<RobotId, RobotModel>
export const robotIds: RobotId[] = ['ur5e', 'iiwa14', 'crx5ia']
