/** Draws a humanoid in the cell. Where its body is comes from outside, for every frame. */
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import type { BodyPose } from '../humanoid/body.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { createRig } from './rig.ts'
import { useModel } from './useModel.ts'

export function Humanoid({ id, pose }: { id: HumanoidId; pose: () => BodyPose }) {
  const scene = useModel(id)
  const rig = useMemo(() => scene && createRig(scene, humanoids[id]), [scene, id])
  useFrame(() => {
    if (!rig) return
    const { root, q } = pose()
    rig.base.position.set(...root.pos)
    rig.base.quaternion.set(...root.quat)
    rig.pose(q)
  }, -2)
  // The cell has Z up, the scene has Y up.
  return rig ? (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      <primitive object={rig.base} />
    </group>
  ) : null
}
