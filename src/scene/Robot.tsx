import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { Group } from 'three'
import { loadedRobot } from '../robots/load.ts'
import { GRIPPER_CLOSED, gripper, gripperAngles, models } from '../robots/models.ts'
import { useProblems } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { motion, reducedMotion, stepPose } from './motion.ts'
import { createRig } from './rig.ts'
import { useModel } from './useModel.ts'

export function Robot() {
  const id = useStudio((s) => s.robotId)
  const scene = loadedRobot(id)
  const rig = useMemo(() => scene && createRig(scene, models[id]), [scene, id])
  const { links } = useProblems()
  const invalidate = useThree((s) => s.invalidate)

  const wanted = useStudio((s) => s.gripper)
  const handScene = useModel(wanted ? 'gripper2f85' : null)
  const hand = useMemo(() => handScene && createRig(handScene, gripper), [handScene])

  useLayoutEffect(() => {
    if (!rig) return
    // A new robot unfolds slightly into its ready pose instead of popping in.
    motion.q = useStudio.getState().goal.map((v) => (reducedMotion() ? v : v * 0.82))
    rig.pose(motion.q)
  }, [rig])

  useLayoutEffect(() => {
    if (!rig || !hand || !wanted) return
    const { tool } = models[id]
    const mount = new Group()
    mount.position.set(...tool.pos)
    mount.quaternion.set(...tool.quat)
    mount.add(hand.base)
    hand.pose(gripperAngles(motion.grip))
    rig.link(tool.link).add(mount)
    invalidate()
    return () => void mount.removeFromParent()
  }, [rig, hand, wanted, id, invalidate])

  useEffect(() => {
    rig?.mark(links)
    const touching = links.has(models[id].links.length)
    hand?.mark(new Set(touching ? gripper.links.map((_, i) => i) : []))
    invalidate()
  }, [rig, hand, links, id, invalidate])

  useFrame((_, dt) => {
    const { goal, closed, change } = useStudio.getState()
    if (!rig || motion.q.length !== goal.length) return
    const grip = [motion.grip]
    const gripGoal = [closed ? GRIPPER_CLOSED : 0]
    // A change of posture brings its own timing, so the arm on screen follows it exactly.
    if (change?.phase === 'moving') motion.q = goal.slice()
    if (reducedMotion()) {
      motion.q = goal.slice()
      grip[0] = gripGoal[0]
    } else {
      // After an idle spell the clock reports one long step; cap it.
      const step = Math.min(dt, 1 / 30)
      const moving = [stepPose(motion.q, goal, step), stepPose(grip, gripGoal, step)]
      if (moving.includes(true)) {
        motion.active = true
        invalidate()
      }
    }
    motion.grip = grip[0]
    rig.pose(motion.q)
    if (wanted) hand?.pose(gripperAngles(motion.grip))
  }, -2)

  return rig ? <primitive object={rig.base} /> : null
}
