import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo } from 'react'
import { loadedRobot } from '../robots/load.ts'
import { models } from '../robots/models.ts'
import { useStudio } from '../state/store.ts'
import { motion, reducedMotion, stepPose } from './motion.ts'
import { createRig } from './rig.ts'

export function Robot() {
  const id = useStudio((s) => s.robotId)
  const scene = loadedRobot(id)
  const rig = useMemo(() => scene && createRig(scene, models[id]), [scene, id])

  useLayoutEffect(() => {
    if (!rig) return
    // A new robot unfolds slightly into its ready pose instead of popping in.
    motion.q = useStudio.getState().goal.map((v) => (reducedMotion() ? v : v * 0.82))
    rig.pose(motion.q)
  }, [rig])

  useFrame(({ invalidate }, dt) => {
    const { goal } = useStudio.getState()
    if (!rig || motion.q.length !== goal.length) return
    if (reducedMotion()) motion.q = goal.slice()
    // After an idle spell the clock reports one long step; cap it.
    else if (stepPose(motion.q, goal, Math.min(dt, 1 / 30))) {
      motion.active = true
      invalidate()
    }
    rig.pose(motion.q)
  }, -2)

  return rig ? <primitive object={rig.base} /> : null
}
