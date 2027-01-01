/** Two views of the same cell, each with its own arm. They share the clock and the camera. */
import { CameraControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { NeutralToneMapping, Vector3 } from 'three'
import type { DirectionalLight } from 'three'
import { isWalker, sideCell } from '../cell/sides.ts'
import type { Side } from '../cell/compare.ts'
import { humanoidOf, isHumanoid } from '../cell/items.ts'
import type { Cell } from '../cell/file.ts'
import { lineFrame } from '../cell/lineFrame.ts'
import { The, the } from '../cell/verdict.ts'
import type { LineFrame } from '../cell/lineFrame.ts'
import { frameAt } from '../cell/planner.ts'
import type { Frame } from '../cell/planner.ts'
import { catalog } from '../robots/catalog.ts'
import { humanoidCatalog } from '../robots/humanoidCatalog.ts'
import { isSide, keyFor, mixedOf, useCompare } from '../state/compare.ts'
import { worked } from '../state/worked.ts'
import { useStudio } from '../state/store.ts'
import { CellView } from './CellView.tsx'
import { Floor } from './Floor.tsx'
import { StudioLight } from './StudioLight.tsx'
import { eyeOf } from './eye.ts'
import { bounds } from './plan.ts'
import { studios } from './theme.ts'

/** Ten minutes of a line show the rhythm, and the slider stays fine enough to use. */
const LINE_SECONDS = 600
/** The shared time runs until the slower one has finished. Next to a humanoid it is the whole shift, because its battery stops come after hours. */
export const lengthOf = (sides: (Side | null | undefined)[]) =>
  Math.max(0, ...sides.map((s) => (s?.plan ? s.plan.seconds : s?.kit ? (sides.some((o) => o && isWalker(o.robot)) ? s.kit.layout.line.hours * 3600 : LINE_SECONDS) : 0)))

export function ComparePair() {
  const { cell, pair, sides, playing } = useCompare()
  const mixed = mixedOf(pair)
  const works = pair.map((r) => sides[keyFor(r, mixed)])
  const length = lengthOf(works.map((w) => (isSide(w) ? w : null)))
  // One clock for both, so they can never drift apart.
  useEffect(() => {
    if (!playing || !length) return
    let before = performance.now()
    let id = requestAnimationFrame(function tick(now) {
      const s = useCompare.getState()
      const time = s.time + Math.min(0.1, Math.max(0, now - before) / 1000) * s.speed
      before = now
      useCompare.setState(time >= length ? { time: length, playing: false } : { time })
      id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [playing, length])
  const controls = useRef<(CameraControls | null)[]>([null, null])
  const follow = (at: 0 | 1) => {
    const [me, other] = [controls.current[at], controls.current[1 - at]]
    if (!me || !other) return
    const [from, to] = [me.getPosition(new Vector3()), me.getTarget(new Vector3())]
    void other.setLookAt(...from.toArray(), ...to.toArray(), false)
  }
  if (!cell) return null
  return (
    <div className="compare-pair">
      {pair.map((robot, i) => {
        const work = works[i]
        const side = isSide(work) ? work : undefined
        const walker = isWalker(robot)
        const name = walker ? humanoidCatalog[robot].short : (catalog[robot].short ?? catalog[robot].name)
        const { again, stop } = useCompare.getState()
        return (
          <figure key={i}>
            <Half key={`${robot} ${mixed}`} cell={side ? side.cell : waiting(cell, robot, mixed)} whole={cell} arm={!walker} side={side} bind={(c) => (controls.current[i] = c)} onLook={() => follow(i as 0 | 1)} name={name} />
            <figcaption>{name}</figcaption>
            {(work === undefined || (typeof work === 'object' && !isSide(work))) && (
              <div className="compare-note" role="status">
                Planning every movement for {walker ? the({ who: robot, name }) : 'this arm'}…
                {typeof work === 'object' && !isSide(work) && (
                  <>
                    <div className="progress">
                      <span style={{ transform: `scaleX(${work.share})` }} />
                    </div>
                    <button className="button" onClick={() => stop(robot)}>
                      Stop planning
                    </button>
                  </>
                )}
              </div>
            )}
            {work === 'stopped' && (
              <div className="compare-note" role="status">
                Planning was stopped.{' '}
                <button className="button" onClick={() => again(robot)}>
                  Plan it now
                </button>
              </div>
            )}
            {work === 'failed' && <p className="compare-note">Planning stopped because of an error in the app. Choose another robot and come back to try again.</p>}
            {side?.why && (
              <p className="compare-note compare-bad" role="alert">
                <strong>
                  {The({ who: robot, name })} cannot do this.
                </strong>{' '}
                {side.why}
              </p>
            )}
            {side && !side.why && <Done side={side} />}
          </figure>
        )
      })}
    </div>
  )
}
/** The cell until its side is worked out. A humanoid that the cell does not have is not there yet. */
function waiting(cell: Cell, who: Side['robot'], mixed: boolean): Cell {
  const own = sideCell(cell, who, mixed)
  return isWalker(who) && !humanoidOf(cell.items) ? { ...own, items: cell.items } : own
}

/** Counts along: finished parts of a line, or when the arm is through with its task. */
function Done({ side }: { side: Side }) {
  const [every, faults] = [useCompare((s) => s.every), useCompare((s) => s.faults)]
  const run = side.kit && worked(side.kit, every, faults).run
  const text = useCompare(({ time }) => (run ? `${run.done.filter((t) => t <= time).length} finished` : side.plan && time >= side.plan.seconds ? `Done after ${side.plan.seconds.toFixed(1)} s` : ''))
  return text ? <p className="compare-done">{text}</p> : null
}

function Half({ cell, whole, arm, side, bind, onLook, name }: { cell: Cell; whole: Cell; arm: boolean; side: Side | undefined; bind: (c: CameraControls | null) => void; onLook: () => void; name: string }) {
  const room = studios[useStudio((s) => s.theme)]
  const [every, faults] = [useCompare((s) => s.every), useCompare((s) => s.faults)]
  const own = side?.kit ? worked(side.kit, every, faults) : null
  // With the numbers of the comparison, which can be others than those of the cell.
  const line = own?.kit.layout.line
  const seen = useMemo(() => (line ? { ...cell, line } : { ...cell, line: undefined }), [cell, line])
  const shown = useRef<{ time: number; of?: unknown; frame: Frame | LineFrame | null }>({ time: -1, frame: null })
  const frame = () => {
    const { time } = useCompare.getState()
    const s = shown.current
    const of = own ?? side
    if (s.time !== time || s.of !== of) {
      const f = own ? lineFrame(own.kit, own.run, own.kit.layout.line, time) : side?.plan ? frameAt(side.plan, Math.min(time, side.plan.seconds)) : null
      shown.current = { time, of, frame: f }
    }
    return shown.current.frame
  }
  return (
    <Canvas
      shadows="percentage"
      frameloop="demand"
      dpr={[1, 1.5]}
      camera={{ fov: 30, near: 0.05, far: 60 }}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: NeutralToneMapping }}
      role="img"
      aria-label={`3D view of the task with the ${name}`}
    >
      <color attach="background" args={[room.backdrop]} />
      <fog attach="fog" args={[room.backdrop, 12, 26]} />
      <Watch of={own ?? side} />
      <Camera cell={whole} bind={bind} onLook={onLook} />
      <Sun cell={whole} bright={room.sun} fill={room.fill} />
      <Suspense fallback={null}>
        <StudioLight intensity={room.room} />
      </Suspense>
      <Floor reflection={0} color={room.floor} polished={room.polished} />
      <CellView arm={arm} cell={side && !side.kit ? cell : seen} kit={own?.kit} frame={frame} />
    </Canvas>
  )
}

/** Draws again whenever the shared time or a result changes. */
function Watch({ of }: { of: unknown }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [invalidate, of])
  useEffect(() => useCompare.subscribe(() => invalidate()), [invalidate])
  return null
}

function Camera({ cell, bind, onLook }: { cell: Cell; bind: (c: CameraControls | null) => void; onLook: () => void }) {
  const ref = useRef<CameraControls>(null)
  const { width, height } = useThree((s) => s.size)
  useLayoutEffect(() => {
    bind(ref.current)
    return () => bind(null)
  })
  useLayoutEffect(() => {
    const { from, to } = eyeOf(cell, width / height, undefined, undefined, cell.items.some((i) => isHumanoid(i.kind)))
    void ref.current?.setLookAt(...from.toArray(), ...to.toArray(), false)
    // Another arm keeps the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height])
  // Only the view under the hand leads. The other one follows, without answering.
  const leading = useRef(false)
  useFrame(() => {
    if (leading.current && ref.current?.active) onLook()
  })
  return (
    <CameraControls ref={ref} minDistance={1} maxDistance={24} maxPolarAngle={Math.PI * 0.493} smoothTime={0.2} onControlStart={() => (leading.current = true)} onSleep={() => (leading.current = false)} />
  )
}

function Sun({ cell, bright, fill }: { cell: Cell; bright: number; fill: number }) {
  const b = bounds(cell.items, cell.robot, 1.3, cell.route?.points)
  const [x, z, half] = [(b.x0 + b.x1) / 2, -(b.y0 + b.y1) / 2, Math.max(1.9, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + 0.3)]
  const sun = useRef<DirectionalLight>(null)
  useLayoutEffect(() => {
    sun.current?.target.position.set(x, 0, z)
    sun.current?.target.updateMatrixWorld()
  }, [x, z])
  const k = half / 1.9
  return (
    <>
      <directionalLight ref={sun} position={[x + 2.2 * k, 4.6 * k, z + 2.4 * k]} intensity={bright} color="#fffcf8" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0002} shadow-normalBias={0.012 * k}>
        <orthographicCamera attach="shadow-camera" args={[-half, half, half, -half, 0.5, 5.7 * k + half + 2]} />
      </directionalLight>
      <directionalLight position={[-3, 2.5, -2.5]} intensity={fill} color="#eef3ff" />
    </>
  )
}
