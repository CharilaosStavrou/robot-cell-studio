import { PerspectiveCamera } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useState } from 'react'
import { NeutralToneMapping } from 'three'
import { isHumanoid, kinds } from '../cell/items.ts'
import type { Kind } from '../cell/items.ts'
import { loadRobot } from '../robots/load.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { RobotId } from '../robots/models.ts'
import { Humanoid } from '../scene/ItemShapes.tsx'
import { StudioLight } from '../scene/StudioLight.tsx'
import { Preview } from './Preview.tsx'

const ready = () => setTimeout(() => (document.title = 'ready'), 1500)
/** Both in the same frame, so that one looks as tall next to the other as it is. */
function Figure({ id }: { id: HumanoidId }) {
  const [there, setThere] = useState(false)
  useEffect(() => void loadRobot(id).then(() => setThere(true)), [id])
  useEffect(() => {
    if (there) setTimeout(ready, 1500)
  }, [there])
  return (
    <>
      <PerspectiveCamera makeDefault fov={24} position={[3.1, 1.5, 3.3]} onUpdate={(c) => c.lookAt(0, 0.88, 0)} />
      <StudioLight intensity={0.85} />
      <directionalLight position={[2.2, 4.6, 2.4]} intensity={2.2} />
      <Humanoid id={id} size={kinds[id].size} />
    </>
  )
}

/** Development only: tools/render-thumbs.mjs photographs this page. */
export default function Thumb({ id }: { id: string }) {
  return (
    <Canvas
      style={{ width: 480, height: 480, background: 'transparent' }}
      gl={{ alpha: true, antialias: true, toneMapping: NeutralToneMapping, preserveDrawingBuffer: true }}
    >
      <Suspense fallback={null}>
        {isHumanoid(id as Kind) ? <Figure id={id as HumanoidId} /> : <Preview id={id as RobotId} turning={false} onReady={ready} />}
      </Suspense>
    </Canvas>
  )
}
