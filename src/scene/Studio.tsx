import { Canvas, useFrame, useStore, useThree } from '@react-three/fiber'
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { NeutralToneMapping, NoToneMapping } from 'three'
import type { DirectionalLight, WebGLRenderer } from 'three'
import { ROBOT } from '../cell/check.ts'
import { toRad } from '../kinematics/math.ts'
import { useCell, useProblems } from '../state/cell.ts'
import { isPlaying, usePlay } from '../state/play.ts'
import { FrameWatch, budget, guessQuality, lower, qualitySettings, smaller } from '../state/quality.ts'
import { STAND_HEIGHT, useLevel, useStudio } from '../state/store.ts'
import { CameraRig } from './CameraRig.tsx'
import { Floor } from './Floor.tsx'
import { usePerf } from '../state/perf.ts'
import { FrameRate } from './FrameRate.tsx'
import { Grab, Items } from './Items.tsx'
import { JointRing } from './JointRing.tsx'
import { SHOWN, Showcase } from './Showcase.tsx'
import { PerfMeter } from './PerfMeter.tsx'
import { Reach } from './Reach.tsx'
import { RoutePath } from './Route.tsx'
import { Robot } from './Robot.tsx'
import { Stand } from './Stand.tsx'
import { StudioLight } from './StudioLight.tsx'
import { TaskPath } from './TaskPath.tsx'
import { ToolHandle } from './ToolHandle.tsx'
import { motion } from './motion.ts'
import { bounds, usePlan } from './plan.ts'
import { drawAtOnce } from './redraw.ts'
import { studios } from './theme.ts'

// Loaded only when the quality level needs it.
const Effects = lazy(() => import('./Effects.tsx'))

function describeDevice(gl: WebGLRenderer) {
  const context = gl.getContext()
  const info = context.getExtension('WEBGL_debug_renderer_info')
  return {
    renderer: String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER)),
    cores: navigator.hardwareConcurrency || 4,
    touch: matchMedia('(pointer: coarse)').matches,
  }
}

/** Lowers the automatic quality level when frames take too long while something moves. */
function AutoQuality() {
  const level = useLevel()
  const watch = useRef(new FrameWatch(budget(matchMedia('(pointer: coarse)').matches)))
  const last = useRef(0)
  const sharpness = useStudio((s) => s.sharpness)
  useEffect(() => watch.current.reset(), [level, sharpness])
  useFrame(() => {
    const now = performance.now()
    const wasActive = motion.active
    motion.active = false
    if (wasActive && last.current && watch.current.push(now - last.current)) {
      const s = useStudio.getState()
      if (s.quality === 'auto') s.set(s.autoLevel === 'low' ? { sharpness: smaller(s.sharpness) } : { autoLevel: lower(s.autoLevel) })
    }
    last.current = now
  }, -3)
  return null
}

/** Store changes come from outside the canvas, so they must ask for a frame. */
function DrawOnChange() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => useStudio.subscribe(() => invalidate()), [invalidate])
  useEffect(() => useCell.subscribe(() => invalidate()), [invalidate])
  useEffect(() => usePlay.subscribe(() => invalidate()), [invalidate])
  const store = useStore()
  useLayoutEffect(() => drawAtOnce(store), [store])
  return null
}

/** The sun covers the whole cell with shadow, and no more than that, to keep shadows sharp. */
function Lights({ shadowMap, sun: bright, fill }: { shadowMap: number; sun: number; fill: number }) {
  const showcase = useStudio((s) => s.showcase)
  const items = useCell((s) => s.items)
  const place = useCell((s) => s.place)
  const way = useCell((s) => s.route?.points)
  const still = useCell((s) => s.moving === null)
  const area = useRef({ x: 0, z: 0, half: 1.9 })
  if (still) {
    const b = showcase ? SHOWN : bounds(items, place, 1.3, way)
    // Rounded, so that small moves do not make the shadows swim.
    const round = (v: number) => Math.round(v * 2) / 2
    area.current = {
      x: round((b.x0 + b.x1) / 2),
      z: -round((b.y0 + b.y1) / 2),
      half: Math.max(1.9, Math.ceil(Math.hypot(b.x1 - b.x0, b.y1 - b.y0)) / 2 + 0.3),
    }
  }
  const { x, z, half } = area.current
  const sun = useRef<DirectionalLight>(null)
  useLayoutEffect(() => {
    if (!sun.current) return
    sun.current.target.position.set(x, 0, z)
    sun.current.target.updateMatrixWorld()
  })
  const k = Math.max(1, half / 1.9)
  return (
    <>
      <directionalLight
        ref={sun}
        key={`${shadowMap} ${half}`}
        position={[x + 2.2 * k, 4.6 * k, z + 2.4 * k]}
        intensity={bright}
        color="#fffcf8"
        castShadow
        shadow-mapSize={[shadowMap, shadowMap]}
        shadow-radius={((shadowMap / 1024) * 3.2) / k}
        shadow-bias={-0.0002}
        shadow-normalBias={0.012 * k}
      >
        <orthographicCamera attach="shadow-camera" args={[-half, half, half, -half, 0.5, 5.7 * k + half + 2]} />
      </directionalLight>
      <directionalLight position={[-3, 2.5, -2.5]} intensity={fill} color="#eef3ff" />
    </>
  )
}

export function Studio() {
  const level = useLevel()
  const settings = qualitySettings[level]
  const sharpness = useStudio((s) => (s.quality === 'auto' && s.autoLevel === 'low' ? s.sharpness : 1))
  const paused = useStudio((s) => s.dialog === 'gallery' || s.dialog === 'compare')
  const started = useStudio((s) => s.started)
  const room = studios[useStudio((s) => s.theme)]
  const starting = useStudio((s) => s.dialog === 'start')
  const showcase = useStudio((s) => s.showcase)
  const clean = useStudio((s) => s.orbit)
  const showFps = useStudio((s) => s.showFps)
  const testing = usePerf((s) => s.phase === 'warm' || s.phase === 'run')
  const place = useCell((s) => s.place)
  const covered = usePlan((s) => s.shown)
  const playing = usePlay((s) => s.mode !== 'off')
  const standBad = useProblems().bad.has(ROBOT)
  const toneMapping = settings.ambientOcclusion ? NoToneMapping : NeutralToneMapping
  const camera = useMemo(() => ({ fov: 30, near: 0.05, far: 60, position: [3.8, 2, 3.4] as const }), [])

  return (
    <Canvas
      className="studio-canvas"
      frameloop={paused || covered ? 'never' : showFps || testing ? 'always' : 'demand'}
      onPointerMissed={() => !isPlaying() && useCell.getState().set({ selected: null })}
      dpr={Math.min(Math.max(1, devicePixelRatio), settings.maxDpr) * sharpness}
      shadows="percentage"
      camera={{ ...camera, position: [...camera.position] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        const device = describeDevice(gl)
        usePerf.setState({ card: device.renderer })
        useStudio.getState().set({ autoLevel: guessQuality(device) })
      }}
      aria-label="3D view of the cell. Drag the blue ball to move the tool, or use the position fields."
      role="img"
    >
      <Lost />
      <Tone mapping={toneMapping} />
      <color attach="background" args={[room.backdrop]} />
      <fog attach="fog" args={[room.backdrop, 5, 13]} />
      <AutoQuality />
      <DrawOnChange />
      <CameraRig />
      <Lights shadowMap={settings.shadowMap} sun={room.sun} fill={room.fill} />
      <Suspense fallback={null}>
        <StudioLight intensity={room.room} />
      </Suspense>
      <Floor reflection={settings.reflection} color={room.floor} polished={room.polished} />
      {starting && <Showcase />}
      {!showcase && (
        <>
          <Reach />
          <Items />
          <TaskPath />
          <RoutePath />
          {showFps && <FrameRate />}
          {testing && <PerfMeter />}
          <group position={[place.x, 0, -place.y]} rotation={[0, toRad(place.turn), 0]}>
            <Grab id={ROBOT}>
              <Stand bad={standBad} />
            </Grab>
            <group position={[0, STAND_HEIGHT, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              {started && (
                <>
                  <Robot />
                  {!playing && !clean && <JointRing />}
                  {!playing && !clean && <ToolHandle />}
                </>
              )}
            </group>
          </group>
        </>
      )}
      <Suspense fallback={null}>
        {settings.ambientOcclusion && <Effects ambientOcclusion={settings.ambientOcclusion} />}
      </Suspense>
    </Canvas>
  )
}

/** The browser can take the graphics card away, for example after the computer slept. Then the picture freezes. */
function Lost() {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    const canvas = gl.domElement
    const set = (lost: boolean) => () => useStudio.getState().set({ lost })
    const [gone, back] = [set(true), set(false)]
    canvas.addEventListener('webglcontextlost', gone)
    canvas.addEventListener('webglcontextrestored', back)
    return () => {
      canvas.removeEventListener('webglcontextlost', gone)
      canvas.removeEventListener('webglcontextrestored', back)
    }
  }, [gl])
  return null
}

function Tone({ mapping }: { mapping: typeof NoToneMapping | typeof NeutralToneMapping }) {
  const { gl, invalidate } = useThree()
  useEffect(() => {
    gl.toneMapping = mapping
    invalidate()
  }, [gl, mapping, invalidate])
  return null
}
