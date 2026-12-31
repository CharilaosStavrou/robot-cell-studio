import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { loadedRobot } from '../robots/load.ts'
import { GRIPPER_CLOSED, models } from '../robots/models.ts'
import { useProblems } from '../state/cell.ts'
import { shownFrame, usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { motion, reducedMotion, stepPose } from './motion.ts'
import { useHand } from './hand.ts'
import { createRig } from './rig.ts'

export function Robot() {
  const id = useStudio((s) => s.robotId)
  const scene = loadedRobot(id)
  const rig = useMemo(() => scene && createRig(scene, models[id]), [scene, id])
  const found = useProblems().links
  const playing = usePlay((s) => s.mode !== 'off')
  const played = useRef(false)
  const invalidate = useThree((s) => s.invalidate)

  useLayoutEffect(() => {
    if (!rig) return
    // A new robot unfolds slightly into its ready pose instead of popping in.
    motion.q = useStudio.getState().goal.map((v) => (reducedMotion() ? v : v * 0.82))
    rig.pose(motion.q)
  }, [rig])

  const wanted = useStudio((s) => s.gripper)
  const kind = useStudio((s) => s.hand)
  const hand = useHand(rig, id, wanted, kind, motion.grip)

  useEffect(() => {
    const links = playing ? new Set<number>() : found
    rig?.mark(links)
    hand?.mark(links.has(models[id].links.length))
    invalidate()
  }, [rig, hand, found, playing, id, invalidate])

  useFrame((_, dt) => {
    const { goal, closed, change } = useStudio.getState()
    if (!rig || motion.q.length !== goal.length) return
    // The task sets the arm exactly. It is a plan at real speeds, so nothing is eased here.
    const shown = shownFrame()
    if (shown?.joints.length === goal.length) {
      motion.q = shown.joints.slice()
      motion.grip = shown.grip
      motion.active ||= usePlay.getState().mode === 'playing'
      played.current = true
      rig.pose(motion.q)
      hand?.grip(motion.grip)
      return
    }
    if (played.current) {
      played.current = false
      motion.q = goal.slice()
      motion.grip = closed ? GRIPPER_CLOSED : 0
    }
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
    if (wanted) hand?.grip(motion.grip)
  }, -2)

  return rig ? <primitive object={rig.base} /> : null
}
