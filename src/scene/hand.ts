/** What an arm carries on its flange: the 2F-85, the vacuum gripper or nothing. */
import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Group } from 'three'
import type { Object3D } from 'three'
import { gripper, gripperAngles, models } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { createRig } from './rig.ts'
import type { Rig } from './rig.ts'
import { useModel } from './useModel.ts'

export interface HandRig {
  base: Object3D
  /** The angle of the fingers, or 1 for suction. */
  grip: (value: number) => void
  /** Shows it in red. */
  mark: (bad: boolean) => void
}

let vacuum: typeof import('./vacuum.ts') | null = null

export function useHand(rig: Rig | null | undefined, robot: RobotId, on: boolean, hand: Hand | undefined, start = 0): HandRig | null {
  const invalidate = useThree((s) => s.invalidate)
  const scene = useModel(on && !hand ? 'gripper2f85' : null)
  const [ready, setReady] = useState(vacuum !== null)
  const cups = on && hand !== undefined
  useEffect(() => {
    if (cups && !ready) void import('./vacuum.ts').then((v) => ((vacuum = v), setReady(true)), () => undefined)
  }, [cups, ready])
  const own = useMemo((): HandRig | null => {
    if (cups) return ready ? vacuum!.vacuumRig() : null
    if (!scene) return null
    const fingers = createRig(scene, gripper)
    return {
      base: fingers.base,
      grip: (value) => fingers.pose(gripperAngles(value)),
      mark: (bad) => fingers.mark(new Set(bad ? gripper.links.map((_, i) => i) : [])),
    }
  }, [cups, ready, scene])
  useLayoutEffect(() => {
    if (!rig || !own) return
    const { tool } = models[robot]
    const mount = new Group()
    mount.position.set(...tool.pos)
    mount.quaternion.set(...tool.quat)
    mount.add(own.base)
    own.grip(start)
    rig.link(tool.link).add(mount)
    invalidate()
    return () => void mount.removeFromParent()
    // `start` only matters for the first moment, before the next frame sets it again.
  }, [rig, own, robot, invalidate])
  return own
}
