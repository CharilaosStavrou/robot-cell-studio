import { PerspectiveCamera } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Group } from 'three'
import { loadRobot, loadedRobot } from '../robots/load.ts'
import { highestPoint } from '../kinematics/fk.ts'
import { models } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { reducedMotion } from '../scene/motion.ts'
import { createRig } from '../scene/rig.ts'
import { StudioLight } from '../scene/StudioLight.tsx'

/** One robot on a slow turntable, framed the same way for every model. */
export function Preview({ id, turning, onReady }: { id: RobotId; turning: boolean; onReady?: () => void }) {
  const [scene, setScene] = useState(() => loadedRobot(id))
  const table = useRef<Group>(null)
  const { invalidate } = useThree()

  useEffect(() => {
    let live = true
    // A failed preview keeps showing the still picture behind it.
    loadRobot(id).then((s) => live && setScene(s), () => undefined)
    return () => {
      live = false
    }
  }, [id])

  const rig = useMemo(() => {
    if (!scene) return null
    const r = createRig(scene, models[id])
    r.pose(models[id].ready)
    return r
  }, [scene, id])
  useEffect(() => {
    if (rig) onReady?.()
    invalidate()
  }, [rig, onReady, invalidate])
  useFrame((_, dt) => {
    if (table.current && turning && !reducedMotion()) table.current.rotation.y += Math.min(dt, 0.05) * 0.45
  })

  return (
    <>
      <PerspectiveCamera makeDefault fov={24} position={[1.5, 1.05, 2]} onUpdate={(c) => c.lookAt(0, 0.38, 0)} />
      <StudioLight intensity={0.85} />
      <directionalLight position={[2.2, 4.6, 2.4]} intensity={2.2} />
      {/* Larger arms are shown smaller, so that all of them fit. */}
      <group ref={table} scale={Math.min(1, 0.95 / models[id].reach.radius, 0.74 / highestPoint(models[id], models[id].ready))}>
        <group position={[-0.22, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          {rig && <primitive object={rig.base} />}
        </group>
      </group>
    </>
  )
}
