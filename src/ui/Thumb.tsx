import { Canvas } from '@react-three/fiber'
import { Suspense } from 'react'
import { NeutralToneMapping } from 'three'
import type { RobotId } from '../robots/models.ts'
import { Preview } from './Preview.tsx'

/** Development only: tools/render-thumbs.mjs photographs this page. */
export default function Thumb({ id }: { id: string }) {
  return (
    <Canvas
      style={{ width: 480, height: 480, background: 'transparent' }}
      gl={{ alpha: true, antialias: true, toneMapping: NeutralToneMapping, preserveDrawingBuffer: true }}
    >
      <Suspense fallback={null}>
        <Preview id={id as RobotId} turning={false} onReady={() => setTimeout(() => (document.title = 'ready'), 1500)} />
      </Suspense>
    </Canvas>
  )
}
