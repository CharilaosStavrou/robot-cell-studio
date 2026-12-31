import { View } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { NeutralToneMapping } from 'three'
import { catalog } from '../robots/catalog.ts'
import { robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { humanoidOf, kinds } from '../cell/items.ts'
import { swapped } from '../cell/humanoid.ts'
import { humanoidCatalog } from '../robots/humanoidCatalog.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { Modal } from './Modal.tsx'
import { Preview } from './Preview.tsx'
import { HumanoidSpecs, Specs } from './SpecCard.tsx'

export default function Gallery() {
  const area = useRef<HTMLDivElement>(null)
  return (
    <Modal title="Choose a robot" className="gallery">
      <div ref={area} className="cards">
        {robotIds.map((id) => (
          <Card key={id} id={id} />
        ))}
      </div>
      <h3 className="cards-head">Humanoids</h3>
      <div className="cards cards-two">
        <HumanoidCard id="apollo" />
        <HumanoidCard id="g1" />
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

/** A picture only: the 3D model is loaded when the humanoid is in the cell. */
function HumanoidCard({ id }: { id: HumanoidId }) {
  const set = useStudio((s) => s.set)
  const { add, setItems } = useCell()
  const items = useCell((s) => s.items)
  const known = humanoidOf(items)
  const { maker, name, blurb } = humanoidCatalog[id]
  const current = known?.kind === id
  return (
    <article className="card" data-current={current}>
      <div className="card-view">
        <img src={`/thumbs/${id}.webp`} alt="" loading="lazy" />
      </div>
      <p className="maker">{maker}</p>
      <h3>{name}</h3>
      <p className="blurb">{blurb}</p>
      <HumanoidSpecs id={id} />
      <button
        className="button button-main"
        onClick={() => {
          set({ dialog: null })
          if (current) return useCell.getState().set({ selected: known.id })
          if (!known) return add(id)
          setItems(swapped(items, id))
          useCell.getState().set({ selected: `${id}-1` })
        }}
      >
        {current ? 'Show it in the cell' : known ? `Use it instead of the ${kinds[known.kind].label}` : `Add ${name} to the cell`}
      </button>
    </article>
  )
}
