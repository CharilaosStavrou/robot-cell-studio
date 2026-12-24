import { useFrame, useThree } from '@react-three/fiber'
import { countFrame } from '../state/perf.ts'

/** Reports every drawn frame to the performance test. */
export function PerfMeter() {
  const gl = useThree((s) => s.gl)
  useFrame(() => countFrame(performance.now(), `${gl.domElement.width} × ${gl.domElement.height}`))
  return null
}
