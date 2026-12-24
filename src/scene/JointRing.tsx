import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Quaternion, Vector3 } from 'three'
import type { Group } from 'three'
import { linkPoses } from '../kinematics/fk.ts'
import { quatConj, quatFromAxisAngle, quatMul } from '../kinematics/math.ts'
import { models } from '../robots/models.ts'
import { useStudio } from '../state/store.ts'
import { motion } from './motion.ts'
import { GUIDE_LAYER, colors } from './theme.ts'

const RADIUS = 0.15

/** Shows which way a joint turns, how far it may go and where it is now. */
export function JointRing() {
  const joint = useStudio((s) => s.activeJoint)
  const id = useStudio((s) => s.robotId)
  return joint === null || !models[id].joints[joint] ? null : <Ring key={`${id}${joint}`} joint={joint} />
}

function Ring({ joint }: { joint: number }) {
  const model = useStudio((s) => models[s.robotId])
  const frame = useRef<Group>(null)
  const needle = useRef<Group>(null)
  const spec = model.joints[joint]
  const link = model.links.findIndex((l) => l.joint === joint)
  const toAxis = useMemo(
    () => new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...spec.axis)),
    [spec],
  )
  const arc = Math.min(spec.max - spec.min, Math.PI * 2)
  const start = spec.max - spec.min >= Math.PI * 2 ? 0 : spec.min

  useFrame(() => {
    if (!frame.current || !needle.current || motion.q.length !== model.joints.length) return
    const pose = linkPoses(model, motion.q)[link]
    // Undo the joint's own turn, so the ring stays still while the needle moves.
    const rest = quatMul(pose.quat, quatConj(quatFromAxisAngle(spec.axis, motion.q[joint])))
    frame.current.position.set(...pose.pos)
    frame.current.quaternion.set(...rest).multiply(toAxis)
    needle.current.rotation.z = motion.q[joint]
  })

  const paint = (color: string, opacity: number) => (
    <meshBasicMaterial color={color} transparent opacity={opacity} depthTest={false} depthWrite={false} toneMapped={false} />
  )
  return (
    <group ref={frame}>
      <mesh layers={GUIDE_LAYER} rotation={[0, 0, start]} renderOrder={10}>
        <torusGeometry args={[RADIUS, 0.0022, 8, 128, arc]} />
        {paint(colors.accent, 0.75)}
      </mesh>
      <group ref={needle}>
        <mesh layers={GUIDE_LAYER} position={[RADIUS / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]} renderOrder={10}>
          <cylinderGeometry args={[0.0014, 0.0014, RADIUS, 8]} />
          {paint(colors.accent, 0.6)}
        </mesh>
        <mesh layers={GUIDE_LAYER} position={[RADIUS, 0, 0]} renderOrder={11}>
          <sphereGeometry args={[0.0095, 20, 14]} />
          {paint(colors.accent, 1)}
        </mesh>
      </group>
    </group>
  )
}
