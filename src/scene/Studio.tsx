import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, lazy, useEffect, useMemo, useRef } from 'react'
import { NeutralToneMapping, NoToneMapping } from 'three'
import type { WebGLRenderer } from 'three'
import { FrameWatch, guessQuality, lower, qualitySettings } from '../state/quality.ts'
import { STAND_HEIGHT, useLevel, useStudio } from '../state/store.ts'
import { CameraRig } from './CameraRig.tsx'
import { Floor } from './Floor.tsx'
import { JointRing } from './JointRing.tsx'
import { Reach } from './Reach.tsx'
import { Robot } from './Robot.tsx'
import { Stand } from './Stand.tsx'
import { StudioLight } from './StudioLight.tsx'
import { ToolHandle } from './ToolHandle.tsx'
import { motion } from './motion.ts'
import { colors } from './theme.ts'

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
  const watch = useRef(new FrameWatch())
  const last = useRef(0)
  useEffect(() => watch.current.reset(), [level])
  useFrame(() => {
    const now = performance.now()
    const wasActive = motion.active
    motion.active = false
    if (wasActive && last.current && watch.current.push(now - last.current)) {
      const s = useStudio.getState()
      if (s.quality === 'auto' && s.autoLevel !== 'low') s.set({ autoLevel: lower(s.autoLevel) })
    }
    last.current = now
  }, -3)
  return null
}

/** Store changes come from outside the canvas, so they must ask for a frame. */
function DrawOnChange() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => useStudio.subscribe(() => invalidate()), [invalidate])
  return null
}

function Lights({ shadowMap }: { shadowMap: number }) {
  return (
    <>
      <directionalLight
        key={shadowMap}
        position={[2.2, 4.6, 2.4]}
        intensity={2.6}
        color="#fffcf8"
        castShadow
        shadow-mapSize={[shadowMap, shadowMap]}
        shadow-radius={(shadowMap / 1024) * 3.2}
        shadow-bias={-0.0002}
        shadow-normalBias={0.012}
      >
        <orthographicCamera attach="shadow-camera" args={[-1.9, 1.9, 1.9, -1.9, 0.5, 9]} />
      </directionalLight>
      <directionalLight position={[-3, 2.5, -2.5]} intensity={0.8} color="#eef3ff" />
    </>
  )
}

export function Studio() {
  const level = useLevel()
  const settings = qualitySettings[level]
  const paused = useStudio((s) => s.dialog === 'gallery')
  const started = useStudio((s) => s.started)
  const toneMapping = settings.ambientOcclusion ? NoToneMapping : NeutralToneMapping
  const camera = useMemo(() => ({ fov: 30, near: 0.05, far: 60, position: [3.8, 2, 3.4] as const }), [])

  return (
    <Canvas
      className="studio-canvas"
      frameloop={paused ? 'never' : 'demand'}
      dpr={[1, settings.maxDpr]}
      shadows="percentage"
      camera={{ ...camera, position: [...camera.position] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        useStudio.getState().set({ autoLevel: guessQuality(describeDevice(gl)) })
      }}
      aria-label="3D view of the robot. Drag the blue ball to move the tool, or use the position fields."
      role="img"
    >
      <Tone mapping={toneMapping} />
      <color attach="background" args={[colors.backdrop]} />
      <fog attach="fog" args={[colors.backdrop, 5, 13]} />
      <AutoQuality />
      <DrawOnChange />
      <CameraRig />
      <Lights shadowMap={settings.shadowMap} />
      <Suspense fallback={null}>
        <StudioLight intensity={0.72} />
      </Suspense>
      <Floor reflection={settings.reflection} />
      <Stand />
      <Reach />
      <group position={[0, STAND_HEIGHT, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        {started && (
          <>
            <Robot />
            <JointRing />
            <ToolHandle />
          </>
        )}
      </group>
      <Suspense fallback={null}>
        {settings.ambientOcclusion && <Effects ambientOcclusion={settings.ambientOcclusion} />}
      </Suspense>
    </Canvas>
  )
}

function Tone({ mapping }: { mapping: typeof NoToneMapping | typeof NeutralToneMapping }) {
  const { gl, invalidate } = useThree()
  useEffect(() => {
    gl.toneMapping = mapping
    invalidate()
  }, [gl, mapping, invalidate])
  return null
}
