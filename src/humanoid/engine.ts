/** Everything the page needs to show a humanoid that moves. Loaded only when a cell has one. */
import type { Engine } from '../cell/walker.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { BodyPose } from './body.ts'
import { feetAt } from './gait.ts'
import { hanging, manners, poseAt, standing } from './plan.ts'

const still = new Map<HumanoidId, BodyPose>()
export const engine: Engine = {
  poseAt,
  standing(robot) {
    let pose = still.get(robot)
    if (!pose) {
      const { stride } = manners[robot]
      const arms = hanging(manners[robot])
      const { root, q } = poseAt({
        robot, seconds: 1, stride, first: feetAt({ x: 0, y: 0, a: 0 }, stride.half), steps: [], posture: standing(robot), changes: [],
        arms: [{ kind: 'free', start: 0, seconds: 1, from: arms, to: arms }], grip: null, stages: [], box: null, goal: null,
      }, 0)
      still.set(robot, (pose = { root, q }))
    }
    return pose
  },
}
