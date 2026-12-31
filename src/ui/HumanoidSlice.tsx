/**
 * A first look at the two humanoids, with a fixed layout: /?humanoids. It stays apart from the
 * rest of the app and is loaded only for this address.
 */
import { CameraControls, Line } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { NeutralToneMapping, NoToneMapping } from 'three'
import type { Group, Mesh } from 'three'
import { balance } from '../humanoid/check.ts'
import { bodyPoses, frameOf, support } from '../humanoid/body.ts'
import { hanging, manners, poseAt } from '../humanoid/plan.ts'
import type { HumanoidPlan, Moment } from '../humanoid/plan.ts'
import { sliceInput, watcher } from '../humanoid/slice.ts'
import planUrl from '../humanoid/slice.json?url'
import { loadAt, standing, walking } from '../humanoid/task.ts'
import { humanoids } from '../robots/humanoids.ts'
import { Floor } from '../scene/Floor.tsx'
import { Humanoid } from '../scene/Humanoid.tsx'
import { shapes } from '../scene/ItemShapes.tsx'
import { StudioLight } from '../scene/StudioLight.tsx'
import { useModel } from '../scene/useModel.ts'
import { colors, studios } from '../scene/theme.ts'
import { feetAt } from '../humanoid/gait.ts'
import { guessQuality, qualitySettings } from '../state/quality.ts'
import type { QualityLevel } from '../state/quality.ts'
import '../humanoid.css'

const Effects = lazy(() => import('../scene/Effects.tsx'))
const query = new URLSearchParams(location.search)
const numbers = (key: string) => query.get(key)?.split(',').map(Number).filter(Number.isFinite)
/** What is on the page: seconds into the plan, playing or not. It changes on every frame, so it lives outside React. */
const clock = { time: numbers('t')?.[0] ?? 0, playing: !query.has('t') && !matchMedia('(prefers-reduced-motion: reduce)').matches, speed: 1 }

/** Where Apollo is along the scene, for the picture on a narrow screen. */
const apollo = { x: 0 }

const words: Record<HumanoidPlan['stages'][number]['kind'], string> = {
  walk: 'Walks to the box', reach: 'Bends and reaches', grip: 'Takes the box between both palms', lift: 'Lifts the box', carry: 'Carries it',
  lower: 'Bends its knees and puts it down', release: 'Lets go', rise: 'Stands up', stand: 'Steps back',
}

export default function HumanoidSlice() {
  const [plan, setPlan] = useState<HumanoidPlan | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const file = import.meta.env.DEV && query.get('file')
    fetch(file || planUrl).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((f) => setPlan(f.plan ?? f), () => setFailed(true))
  }, [])
  if (failed) return <p className="slice-note">The plan did not load. Reload the page to try again.</p>
  return plan ? <Show plan={plan} /> : <p className="slice-note">Loading the robots</p>
}

function Show({ plan }: { plan: HumanoidPlan }) {
  const [playing, setPlaying] = useState(clock.playing)
  const [weight, setWeight] = useState(query.has('weight'))
  const [level, setLevel] = useState<QualityLevel>((query.get('quality') as QualityLevel) || 'medium')
  const settings = qualitySettings[level]
  const label = useRef<HTMLParagraphElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const play = (on: boolean) => {
    if (on && clock.time >= plan.seconds) clock.time = 0
    clock.playing = on
    setPlaying(on)
  }
  const room = studios.light
  return (
    <div className="slice" data-clean={query.has('clean')}>
      <Canvas
        shadows="percentage"
        dpr={Math.min(Math.max(1, devicePixelRatio), settings.maxDpr)}
        camera={{ fov: 30, near: 0.05, far: 60, position: [2.25, 1.75, -6.1] }}
        gl={{ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: query.has('clean') }}
        onCreated={({ gl }) => {
          const context = gl.getContext()
          const info = context.getExtension('WEBGL_debug_renderer_info')
          const renderer = String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER))
          if (!query.has('quality')) setLevel(guessQuality({ renderer, cores: navigator.hardwareConcurrency || 4, touch: matchMedia('(pointer: coarse)').matches }))
        }}
        aria-label="Apollo carries a carton from a table to a pallet. The Unitree G1 stands beside it."
        role="img"
      >
        <Tone mapped={!settings.ambientOcclusion} />
        <color attach="background" args={[room.backdrop]} />
        <fog attach="fog" args={[room.backdrop, 9, 22]} />
        <Suspense fallback={null}>
          <StudioLight intensity={room.room} />
        </Suspense>
        <Sun size={settings.shadowMap} />
        <Floor reflection={settings.reflection} color={room.floor} polished />
        <Camera />
        <Cell plan={plan} weight={weight} />
        <Ticker plan={plan} onEnd={() => play(false)} label={label} slider={slider} />
        <Suspense fallback={null}>{settings.ambientOcclusion && <Effects ambientOcclusion={settings.ambientOcclusion} />}</Suspense>
      </Canvas>
      <header>
        <h1>First steps</h1>
        <p>Apptronik Apollo and Unitree G1 in Robot Cell Studio. A fixed layout, to look at the movement.</p>
      </header>
      <section aria-label="Player">
        <p ref={label} className="slice-stage" />
        <div>
          <button className="button" onClick={() => play(!playing)}>{playing ? 'Pause' : 'Play'}</button>
          <input
            ref={slider} type="range" min={0} max={plan.seconds} step={0.01} defaultValue={clock.time} aria-label="Time"
            onChange={(e) => {
              play(false)
              clock.time = Number(e.target.value)
            }}
          />
          <label><input type="checkbox" checked={weight} onChange={(e) => setWeight(e.target.checked)} /> Centre of mass</label>
        </div>
        <p className="slice-limits">
          Balance while walking, motors and control are not simulated. While Apollo stands and lifts, the common centre of mass of robot and
          box is calculated and stays above its feet. The walking speed of at most 0.7 m/s and the carton of {plan.box?.weight} kg are assumptions.
        </p>
        <p className="slice-credits">
          Models: <a href="/licenses/apollo.txt">Apollo, Apache 2.0</a> and <a href="/licenses/g1.txt">G1, BSD 3-Clause, © Unitree Robotics</a>, from MuJoCo Menagerie, simplified. Not
          affiliated with the makers.
        </p>
      </section>
    </div>
  )
}

function Tone({ mapped }: { mapped: boolean }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.toneMapping = mapped ? NeutralToneMapping : NoToneMapping
  }, [gl, mapped])
  return null
}

function Sun({ size }: { size: number }) {
  const half = 3.6
  return (
    <>
      <directionalLight position={[3.6, 7, -4.6]} intensity={studios.light.sun} color="#fffcf8" castShadow shadow-mapSize={[size, size]} shadow-radius={2} shadow-bias={-0.0002} shadow-normalBias={0.02}>
        <orthographicCamera attach="shadow-camera" args={[-half, half, half, -half, 0.5, 18]} />
        <object3D attach="target" position={[1.3, 0, -0.5]} />
      </directionalLight>
      <directionalLight position={[-3, 2.5, 3.5]} intensity={studios.light.fill} color="#eef3ff" />
    </>
  )
}

function Camera() {
  const controls = useRef<CameraControls>(null)
  const aspect = useThree((s) => s.size.width / s.size.height)
  /** A tall screen is too narrow for the whole scene, so the picture goes along with Apollo until someone turns it. */
  const follows = useRef(true)
  useFrame(() => {
    if (aspect >= 0.8 || !follows.current || !controls.current || query.has('cam')) return
    void controls.current.setLookAt(apollo.x + 0.7, 2.3, -7.9, apollo.x + 0.1, 0.42, -0.5, false)
  }, -4)
  useEffect(() => {
    const view = numbers('cam')
    const k = aspect < 0.8 ? 1.75 : aspect < 1.3 ? 1.3 : 1
    const [x, y, z, tx, ty, tz] = view?.length === 6 ? view : [1.6 + 0.65 * k, 0.4 + 1.35 * k, -0.6 - 5.5 * k, 1.6, k > 1 ? 0.5 : 0.62, -0.6]
    void controls.current?.setLookAt(x, y, z, tx, ty, tz, false)
  }, [aspect])
  return <CameraControls ref={controls} onControlStart={() => (follows.current = false)} minDistance={1} maxDistance={14} maxPolarAngle={1.52} />
}

/** Moves the clock, once for every frame and before anything is drawn. */
function Ticker({ plan, onEnd, label, slider }: {
  plan: HumanoidPlan; onEnd: () => void; label: React.RefObject<HTMLParagraphElement | null>; slider: React.RefObject<HTMLInputElement | null>
}) {
  useFrame((_, dt) => {
    if (clock.playing) {
      clock.time = Math.min(plan.seconds, clock.time + Math.min(dt, 0.1) * clock.speed)
      if (clock.time >= plan.seconds) onEnd()
    }
    if (slider.current && document.activeElement !== slider.current) slider.current.value = String(clock.time)
    const stage = plan.stages.findLast((s) => s.start <= clock.time)
    if (label.current) label.current.textContent = `${clock.time.toFixed(1)} s of ${plan.seconds.toFixed(1)} s · ${stage ? words[stage.kind] : ''}`
    document.documentElement.dataset.drawn = String(clock.time)
  }, -5)
  return null
}

/** The G1 has nothing to do yet. It stands where it is put. */
const watching: HumanoidPlan = {
  robot: 'g1', seconds: 1, first: feetAt(watcher, manners.g1.stride.half), steps: [], posture: standing('g1'), changes: [],
  arms: [{ kind: 'free', start: 0, seconds: 1, from: hanging(manners.g1), to: hanging(manners.g1) }], grip: null, stages: [], box: null, worlds: [],
}

function Cell({ plan, weight }: { plan: HumanoidPlan; weight: boolean }) {
  const box = useRef<Group>(null)
  const last = useRef<{ time: number; moment: Moment } | null>(null)
  const now = () => {
    if (last.current?.time !== clock.time) last.current = { time: clock.time, moment: poseAt(plan, clock.time) }
    apollo.x = last.current!.moment.root.pos[0]
    return last.current!.moment
  }
  const still = useMemo(() => poseAt(watching, 0), [])
  const ready = [useModel('apollo'), useModel('g1')].every(Boolean)
  useEffect(() => {
    document.documentElement.dataset.ready = String(ready)
  }, [ready])
  useFrame(() => {
    if (!box.current) return
    const held = now().box
    const item = plan.worlds[clock.time < plan.stages.find((s) => s.kind === 'lift')!.start ? 0 : 1].find((i) => i.id === sliceInput.box)!
    if (held) {
      const [x, y, z] = held.pos
      box.current.position.set(x, z, -y)
      box.current.quaternion.set(held.quat[0], held.quat[2], -held.quat[1], held.quat[3])
    } else {
      box.current.position.set(item.x, item.z, -item.y)
      box.current.rotation.set(0, (item.turn * Math.PI) / 180, 0)
    }
  }, -1)
  return (
    <>
      {plan.worlds[0].map((item) => {
        const Shape = shapes[item.kind]
        return (
          <group key={item.id} ref={item.id === sliceInput.box ? box : undefined} position={[item.x, item.z, -item.y]} rotation={[0, (item.turn * Math.PI) / 180, 0]}>
            <Shape size={item.size} make={item.make} />
          </group>
        )
      })}
      <Humanoid id={plan.robot} pose={now} />
      {plan.robot === 'apollo' && <Humanoid id="g1" pose={() => still} />}
      {weight && <Weight plan={plan} now={now} />}
    </>
  )
}

/** The area of the feet on the floor, and the point below the common centre of mass. */
function Weight({ plan, now }: { plan: HumanoidPlan; now: () => Moment }) {
  const dot = useRef<Mesh>(null)
  const ball = useRef<Mesh>(null)
  const [ring, setRing] = useState<[number, number, number][]>([])
  const shown = useRef('')
  useFrame(() => {
    const m = now()
    const load = loadAt(plan, m, clock.time)
    const { at } = balance(plan.robot, m, load)
    dot.current?.position.set(at[0], 0.006, -at[1])
    ball.current?.position.set(at[0], at[2], -at[1])
    const model = humanoids[plan.robot]
    const poses = bodyPoses(model, m)
    const area = walking(plan, clock.time) ? [] : support(model, model.soles.map((s) => frameOf(poses, s)))
    const key = area.flat().map((v) => v.toFixed(3)).join()
    if (key === shown.current) return
    shown.current = key
    setRing(area.length ? [...area, area[0]].map(([x, y]) => [x, 0.006, -y]) : [])
  })
  return (
    <>
      {ring.length > 0 && <Line points={ring} color={colors.accent} lineWidth={3} toneMapped={false} />}
      <mesh ref={dot} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
        <circleGeometry args={[0.022, 32]} />
        <meshBasicMaterial color={colors.bad} toneMapped={false} />
      </mesh>
      <mesh ref={ball} renderOrder={6}>
        <sphereGeometry args={[0.028, 24, 16]} />
        <meshBasicMaterial color={colors.bad} toneMapped={false} depthTest={false} transparent opacity={0.85} />
      </mesh>
    </>
  )
}
