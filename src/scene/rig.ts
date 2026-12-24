import { Mesh, Quaternion, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { RobotModel } from '../kinematics/model.ts'

export interface Rig {
  base: Object3D
  pose: (q: readonly number[]) => void
}

const axis = new Vector3()
const turn = new Quaternion()

/** Copies a loaded robot (sharing its geometry) and returns a function that poses it. */
export function createRig(scene: Object3D, model: RobotModel): Rig {
  const base = scene.getObjectByName(`link_${model.links[0].name}`)!.clone(true)
  base.traverse((o) => {
    if (o instanceof Mesh) o.castShadow = o.receiveShadow = true
  })
  const moving = model.links.flatMap((link) => {
    if (link.joint === null) return []
    const node = base.getObjectByName(`link_${link.name}`)
    if (!node) throw new Error(`${model.id}: link ${link.name} is missing from the 3D model`)
    return [{ node, rest: new Quaternion(...link.quat), joint: link.joint }]
  })
  return {
    base,
    pose(q) {
      for (const { node, rest, joint } of moving) {
        axis.fromArray(model.joints[joint].axis)
        node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(axis, q[joint]))
      }
    },
  }
}
