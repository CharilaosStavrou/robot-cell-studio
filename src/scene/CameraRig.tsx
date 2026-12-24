import { CameraControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import type { PerspectiveCamera } from 'three'
import { useStudio } from '../state/store.ts'
import { motion, reducedMotion } from './motion.ts'
import { GUIDE_LAYER } from './theme.ts'

/** Camera position and look-at point. Tall screens need more distance. */
function homeView(aspect: number): [number, number, number, number, number, number] {
  const k = aspect < 0.9 ? 1.45 : aspect < 1.4 ? 1.15 : 1
  const look = [0.2, 0.62, 0]
  const from = [2.12 * k, 0.8 * k, 2.72 * k]
  return [look[0] + from[0], look[1] + from[1], look[2] + from[2], look[0], look[1], look[2]]
}

export function CameraRig() {
  const controls = useRef<CameraControls>(null)
  const { camera, raycaster, invalidate } = useThree()
  const { width, height } = useThree((s) => s.size)
  const aspect = width / height
  const reset = useStudio((s) => s.viewReset)
  const started = useStudio((s) => s.started)
  const dragging = useStudio((s) => s.dragging)

  useEffect(() => {
    camera.layers.enable(GUIDE_LAYER)
    raycaster.layers.enable(GUIDE_LAYER)
  }, [camera, raycaster])

  // Shifts the picture so the robot sits in the space the panels leave free.
  useEffect(() => {
    const wide = window.innerWidth > 860
    const [dx, dy] = wide ? [Math.min(150, width * 0.1), 0] : [0, -height * 0.05]
    ;(camera as PerspectiveCamera).setViewOffset(width, height, dx, dy, width, height)
    invalidate()
  }, [camera, width, height, invalidate])

  useEffect(() => {
    const c = controls.current
    if (!c || !started) return
    const [x, y, z, ...look] = homeView(aspect)
    if (reset === 0 && !reducedMotion()) void c.setLookAt(x * 1.25 + 0.9, y + 0.5, z * 1.15, ...look, false)
    void c.setLookAt(x, y, z, ...look, !reducedMotion())
    invalidate()
    // Only a reset or the first robot moves the camera; resizing must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reset, started])

  useFrame(() => {
    if (controls.current?.active) motion.active = true
  })

  return (
    <CameraControls
      ref={controls}
      enabled={!dragging}
      minDistance={0.9}
      maxDistance={8}
      maxPolarAngle={Math.PI * 0.493}
      smoothTime={0.28}
      draggingSmoothTime={0.09}
      dollySpeed={0.6}
      truckSpeed={1.2}
    />
  )
}
