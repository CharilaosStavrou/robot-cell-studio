/** Draws a humanoid. It stands on the spot of its item, unless a task says where its body is in the cell. */
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { theEngine } from '../cell/walker.ts'
import type { BodyPose } from '../humanoid/body.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { createRig } from './rig.ts'
import { useModel } from './useModel.ts'

export default function Humanoid({ id, pose }: { id: HumanoidId; pose?: () => BodyPose | null | undefined }) {
  const scene = useModel(id)
  const rig = useMemo(() => scene && createRig(scene, humanoids[id]), [scene, id])
  useFrame(() => {
    if (!rig) return
    const { root, q } = pose?.() ?? theEngine()!.standing(id)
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
