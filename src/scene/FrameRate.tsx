import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { create } from 'zustand'

/** The last measurement, for the small counter in the corner. */
export const useFrameRate = create<{ fps: number; slowest: number; pixels: string }>(() => ({
  fps: 0,
  slowest: 0,
  pixels: '',
}))

/**
 * Counts drawn frames. While this is on screen the scene draws all the time; otherwise it
 * would stand still between changes and there would be nothing to count.
 */
export function FrameRate() {
  const gl = useThree((s) => s.gl)
  const run = useRef({ start: 0, last: 0, frames: 0, slowest: 0 })
  useEffect(() => () => useFrameRate.setState({ fps: 0, slowest: 0 }), [])
  useFrame(() => {
    const r = run.current
    const now = performance.now()
    if (r.start === 0 || now - r.last > 1000) Object.assign(r, { start: now, frames: 0, slowest: 0 })
    else {
      r.frames++
      r.slowest = Math.max(r.slowest, now - r.last)
    }
    r.last = now
    if (now - r.start < 1000) return
    useFrameRate.setState({
      fps: Math.round((r.frames * 1000) / (now - r.start)),
      slowest: Math.round(r.slowest),
      pixels: `${gl.domElement.width} × ${gl.domElement.height}`,
    })
    Object.assign(r, { start: now, frames: 0, slowest: 0 })
  })
  return null
}
