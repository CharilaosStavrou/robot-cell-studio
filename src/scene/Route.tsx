import { useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { BufferGeometry, DoubleSide, Float32BufferAttribute } from 'three'
import { markersOf } from '../cell/dock.ts'
import type { Item } from '../cell/items.ts'
import { FLOOR } from '../cell/place.ts'
import { stopWords } from '../cell/route.ts'
import { useCell } from '../state/cell.ts'
import { usePlay } from '../state/play.ts'
import { middles, useWay } from '../state/way.ts'
import { Slab, m } from './ItemShapes.tsx'
import { addPointAt, startMiddle, startPoint } from './drag.ts'
import { GUIDE_LAYER, colors } from './theme.ts'

type P3 = [number, number, number]
const LIFT = 0.006
const at = ([x, y]: [number, number], z = LIFT): P3 => [x, z, -y]
const flat = { layers: GUIDE_LAYER, transparent: true, toneMapped: false, depthWrite: false } as const

/** The path of the mobile robot on the floor, with handles for its points while it is edited. */
export function RoutePath() {
  const way = useWay()
  const items = useCell((s) => s.items)
  const picking = useCell((s) => s.picking === 'path')
  const editing = useCell((s) => s.teachOpen && s.teachTab === 'mobile')
  const production = useCell((s) => s.teachOpen && s.teachTab === 'line')
  const flatView = useCell((s) => s.view === '2d')
  const point = useCell((s) => s.point)
  const off = usePlay((s) => s.mode === 'off')
  return (
    <>
      {way && way.line.length > 1 && (
        <>
          <Lane line={way.line} width={way.mir.size[1]} strong={editing} />
          <Line points={way.line.map((p) => at(p))} color={way.planned ? colors.accent : colors.path} lineWidth={2.2} dashed={!way.planned} dashSize={0.06} gapSize={0.04} {...flat} opacity={off ? 0.95 : 0.5} />
        </>
      )}
      {way?.blocked && off && <Line points={way.blocked.map((p) => at(p, LIFT + 0.002))} color={colors.bad} lineWidth={4} {...flat} />}
      {way?.bump && off && <Outline item={way.bump} />}
      {way?.offer && off && <Line points={way.offer.map((p) => at(p, LIFT + 0.004))} color={colors.offer} lineWidth={3} dashed dashSize={0.1} gapSize={0.06} {...flat} />}
      {way?.nodes.map((n, i) => (
        <group key={n.id} position={at([n.x, n.y])}>
          {i > 0 && (
            <Handle id={n.id} active={editing && off}>
              <Disc radius={n.stop ? 0.13 : 0.085} color={n.id === point && editing ? colors.accent : '#ffffff'} edge={n.id === point && editing ? '#ffffff' : colors.accent} />
            </Handle>
          )}
          {n.stop && !flatView && !(production && !off) && (
            <Html position={[0, i === 0 ? 0.55 : 0.02, i === 0 ? 0 : 0.3]} center zIndexRange={[1, 0]} pointerEvents="none">
              <span className="stop-mark" data-kind={n.stop.kind}>{production ? 'Arm works here' : stopWords[n.stop.kind].label}</span>
            </Html>
          )}
        </group>
      ))}
      {way && !flatView && markersOf(way.nodes, way.mir, items).map((o) => <Marker key={o.id} item={o} />)}
      {way && editing && off && !picking && middles(way.nodes).map((m) => <Middle key={m.after} {...m} />)}
      {picking && !flatView && <Catcher last={way?.nodes.at(-1) ?? null} />}
    </>
  )
}

/** The plate the robot docks to: a V and an L that its scanners recognise. A plain shape, not a copy of a real one. */
function Marker({ item }: { item: Item }) {
  const [deep, wide, tall] = item.size
  const face = (y: number, turn: number, length: number) => <Slab key={y} at={[-deep * 0.1, tall / 2 + 0.012, y]} size={[0.006, tall - 0.024, length]} mat={m.alu} r={0.001} turn={turn} />
  return (
    <group position={[item.x, 0, -item.y]} rotation={[0, (item.turn * Math.PI) / 180, 0]}>
      <Slab at={[0.02, 0.005, 0]} size={[0.09, 0.01, wide]} mat={m.dark} r={0.002} />
      <Slab at={[deep / 2 + 0.004, tall / 2, 0]} size={[0.008, tall, wide]} mat={m.cabinetDark} r={0.002} />
      {face(-wide * 0.3, 0.6, 0.075)}
      {face(-wide * 0.12, -0.6, 0.075)}
      <Slab at={[-deep * 0.35, tall / 2 + 0.012, wide * 0.24]} size={[0.006, tall - 0.024, 0.13]} mat={m.alu} r={0.001} />
      <Slab at={[0, tall / 2 + 0.012, wide * 0.24 + 0.065]} size={[0.03, tall - 0.024, 0.006]} mat={m.alu} r={0.001} />
    </group>
  )
}

/** A strip as wide as the robot. */
function Lane({ line, width, strong }: { line: [number, number][]; width: number; strong: boolean }) {
  const geometry = useMemo(() => {
    // One strip with mitred corners, so that no part of it is drawn twice.
    const unit = (a: [number, number], b: [number, number]) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1])
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
    }
    const apart = line.filter((p, i) => i === 0 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-4)
    // Only where it bends: many points close to a sharp corner would fold the strip over itself.
    let last = [0, 0]
    const way = apart.filter((p, i) => {
      if (i === 0 || i === apart.length - 1) return true
      const next = unit(p, apart[i + 1])
      if (i > 1 && next[0] * last[0] + next[1] * last[1] > 0.9998) return false
      if (i === 1) last = unit(apart[0], p)
      if (next[0] * last[0] + next[1] * last[1] > 0.9998) return false
      last = next
      return true
    })
    const points: number[] = []
    const index: number[] = []
    let joined = false
    const across = (p: [number, number], mx: number, my: number, wide: number) => {
      for (const s of [1, -1]) points.push(p[0] + mx * wide * s, 0.003, -(p[1] + my * wide * s))
      const n = points.length / 3 - 2
      if (joined) index.push(n - 2, n - 1, n, n, n - 1, n + 1)
      joined = true
    }
    way.forEach((p, i) => {
      const into = unit(way[Math.max(0, i - 1)], way[Math.max(1, i)])
      const out = i < way.length - 1 ? unit(p, way[i + 1]) : into
      if (into[0] * out[0] + into[1] * out[1] < -0.3) {
        // Where it nearly turns back, one piece ends and the next begins.
        across(p, -into[1], into[0], width / 2)
        joined = false
        return across(p, -out[1], out[0], width / 2)
      }
      const [mx, my] = [-(into[1] + out[1]), into[0] + out[0]]
      const size = Math.hypot(mx, my)
      across(p, mx / size, my / size, width / size)
    })
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(points, 3))
    g.setIndex(index)
    return g
  }, [line, width])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} layers={GUIDE_LAYER} renderOrder={1}>
      <meshBasicMaterial color={colors.accent} transparent opacity={strong ? 0.13 : 0.08} depthWrite={false} toneMapped={false} side={DoubleSide} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  )
}

function Outline({ item: { x, y, turn, size: [w, d, h] } }: { item: { x: number; y: number; turn: number; size: P3 } }) {
  const ring = (z: number): P3[] => [[-w / 2, z, -d / 2], [w / 2, z, -d / 2], [w / 2, z, d / 2], [-w / 2, z, d / 2], [-w / 2, z, -d / 2]]
  return (
    <group position={[x, 0, -y]} rotation={[0, (turn * Math.PI) / 180, 0]}>
      {[0.008, h].map((z) => (
        <Line key={z} points={ring(z)} color={colors.bad} lineWidth={2.2} depthTest={false} {...flat} />
      ))}
      <mesh layers={GUIDE_LAYER} position={[0, h / 2, 0]}>
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial color={colors.bad} transparent opacity={0.16} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Disc({ radius, color, edge }: { radius: number; color: string; edge: string }) {
  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      <mesh layers={GUIDE_LAYER} position={[0, 0, 0.002]} renderOrder={5}>
        <circleGeometry args={[radius, 40]} />
        <meshBasicMaterial color={edge} toneMapped={false} transparent />
      </mesh>
      <mesh layers={GUIDE_LAYER} position={[0, 0, 0.003]} renderOrder={6}>
        <circleGeometry args={[radius - 0.022, 40]} />
        <meshBasicMaterial color={color} toneMapped={false} transparent />
      </mesh>
    </group>
  )
}

/** Something on the floor that can be pressed. It reaches a little farther than it looks. */
function Press({ radius, active, onPress, children }: { radius: number; active: boolean; onPress: (e: ThreeEvent<PointerEvent>) => void; children: ReactNode }) {
  const gl = useThree((s) => s.gl)
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!over || !active) return
    gl.domElement.style.cursor = 'move'
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [over, active, gl])
  return (
    <group>
      {children}
      {active && (
        <mesh
          layers={GUIDE_LAYER}
          position={[0, 0.01, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          onPointerDown={(e) => {
            if (e.button !== 0 || useCell.getState().view === '2d') return
            e.stopPropagation()
            onPress(e)
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerOver={() => setOver(true)}
          onPointerOut={() => setOver(false)}
        >
          <circleGeometry args={[radius, 20]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      )}
    </group>
  )
}

const Handle = ({ id, active, children }: { id: string; active: boolean; children: ReactNode }) => (
  <Press radius={0.2} active={active} onPress={(e) => startPoint(id, e.nativeEvent)}>
    {children}
  </Press>
)

/** Pull here to put a new point in between. */
function Middle({ after, x, y }: { after: number; x: number; y: number }) {
  return (
    <group position={at([x, y])}>
      <Press radius={0.15} active onPress={(e) => startMiddle(after, e.nativeEvent)}>
        <Disc radius={0.055} color="#dfe7ff" edge={colors.accent} />
      </Press>
    </group>
  )
}

/** Takes the clicks on the floor while a path is drawn, and shows where the next point would go. */
function Catcher({ last }: { last: { x: number; y: number } | null }) {
  const [spot, setSpot] = useState<[number, number] | null>(null)
  const invalidate = useThree((s) => s.invalidate)
  const start = useCell((s) => s.items.find((i) => i.kind === 'mir'))
  const from = last ?? start
  return (
    <>
      <mesh
        layers={GUIDE_LAYER}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(e) => {
          if (e.delta > 6) return
          e.stopPropagation()
          addPointAt(e.point.x, -e.point.z)
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return
          setSpot([e.point.x, -e.point.z])
          invalidate()
        }}
        onPointerOut={() => setSpot(null)}
      >
        <planeGeometry args={[2 * FLOOR, 2 * FLOOR]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      {spot && (
        <group position={at(spot)}>
          <Disc radius={0.07} color="#ffffff" edge={colors.accent} />
        </group>
      )}
      {spot && from && <Line points={[at([from.x, from.y]), at(spot)]} color={colors.accent} lineWidth={1.6} dashed dashSize={0.05} gapSize={0.04} {...flat} />}
    </>
  )
}
