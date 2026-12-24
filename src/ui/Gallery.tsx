import { View } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { NeutralToneMapping } from 'three'
import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { useStudio } from '../state/store.ts'
import { Modal } from './Modal.tsx'
import { Preview } from './Preview.tsx'
import { Specs } from './SpecCard.tsx'

export default function Gallery() {
  const area = useRef<HTMLDivElement>(null)
  return (
    <Modal title="Choose a robot" className="gallery">
      <div ref={area} className="cards">
        {robotIds.map((id) => (
          <Card key={id} id={id} />
        ))}
      </div>
      <p className="note-small">
        Figures come from the manufacturer documents linked on each card. This site is not affiliated with the manufacturers.
      </p>
      <Canvas
        className="gallery-canvas"
        eventSource={area as RefObject<HTMLDivElement>}
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true, toneMapping: NeutralToneMapping }}
        style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}
        aria-hidden
      >
        <View.Port />
      </Canvas>
    </Modal>
  )
}

function Card({ id }: { id: RobotId }) {
  const [ready, setReady] = useState(false)
  const { selectRobot, set } = useStudio()
  const current = useStudio((s) => s.robotId === id)
  const robot = catalog[id]
  return (
    <article className="card" data-current={current}>
      <div className="card-view">
        {!ready && <img src={`/thumbs/${id}.webp`} alt="" />}
        <View className="card-canvas">
          <Suspense fallback={null}>
            <Preview id={id} turning onReady={() => setReady(true)} />
          </Suspense>
        </View>
      </div>
      <p className="maker">{robot.maker}</p>
      <h3>{robot.name}</h3>
      <p className="blurb">{robot.blurb}</p>
      <Specs robot={robot} />
      <button
        className="button button-main"
        onClick={() => {
          set({ dialog: null })
          if (!current) void selectRobot(id)
        }}
      >
        {current ? 'Keep using it' : `Use ${robot.name}`}
      </button>
    </article>
  )
}
