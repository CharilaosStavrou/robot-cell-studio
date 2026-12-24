import { Environment } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'

/** Light from a photographed studio. The file can arrive after the robot, so it asks for a new frame. */
export function StudioLight({ intensity }: { intensity: number }) {
  return (
    <>
      <Environment files="/hdri/studio_small_03_512.hdr" environmentIntensity={intensity} environmentRotation={[0, 2.2, 0]} />
      <Redraw />
    </>
  )
}

function Redraw() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [invalidate])
  return null
}
