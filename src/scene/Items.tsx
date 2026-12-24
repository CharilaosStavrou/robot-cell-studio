import type { ThreeEvent } from '@react-three/fiber'
import { useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Group } from 'three'
import { ROBOT, STAND_HEIGHT, STAND_RADIUS } from '../cell/check.ts'
import type { Item } from '../cell/items.ts'
import { toRad } from '../kinematics/math.ts'
import { useCell, useProblems } from '../state/cell.ts'
import { startDrag, startTurn } from './drag.ts'
import { shapes } from './ItemShapes.tsx'
import { GUIDE_LAYER, colors } from './theme.ts'
import { tint } from './tint.ts'

export function Items() {
  const items = useCell((s) => s.items)
  const { bad } = useProblems()
  return (
    <>
      {items.map((item) => (
        <Solid key={item.id} item={item} bad={bad.has(item.id)} />
      ))}
      <Guides />
      <Selection />
    </>
  )
}

/** Press to select, drag to move. With a finger, only what is selected moves, so the view can turn. */
export function Grab({ id, children }: { id: string; children: ReactNode }) {
  const gl = useThree((s) => s.gl)
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!over) return
    gl.domElement.style.cursor = 'move'
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [over, gl])
  const flat = () => useCell.getState().view === '2d'
  return (
    <group
      onPointerDown={(e: ThreeEvent<PointerEvent>) => {
        if (e.button !== 0 || flat()) return
        // The handle on the tool shows through everything, so it also comes first.
        if (e.intersections.some((i) => i.object.layers.isEnabled(GUIDE_LAYER))) return
        if (e.pointerType === 'touch' && useCell.getState().selected !== id) return
        e.stopPropagation()
        startDrag(id, e.nativeEvent, e.point.y)
      }}
      onClick={(e) => {
        if (flat() || e.delta > 6) return
        e.stopPropagation()
        useCell.getState().set({ selected: id })
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        setOver(true)
      }}
      onPointerOut={() => setOver(false)}
    >
      {children}
    </group>
  )
}

const Solid = memo(function Solid({ item, bad }: { item: Item; bad: boolean }) {
  const ref = useRef<Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const Shape = shapes[item.kind]
  // After every render, because a new size brings new meshes.
  useLayoutEffect(() => {
    if (ref.current) tint(ref.current, bad)
    invalidate()
  })
  return (
    <group ref={ref} position={[item.x, item.z, -item.y]} rotation={[0, toRad(item.turn), 0]}>
      <Grab id={item.id}>
        <Shape size={item.size} />
      </Grab>
    </group>
  )
})

const LINE = { color: colors.accent, transparent: true, toneMapped: false, depthWrite: false } as const

/** Lines on the floor that show what an item snapped to. */
function Guides() {
  const guides = useCell((s) => s.guides)
  const z = useCell((s) => s.items.find((i) => i.id === s.moving)?.z ?? 0) + 0.006
  return guides.map((g) => (
    <Line
      key={g.axis}
      layers={GUIDE_LAYER}
      points={
        g.axis === 'x'
          ? [[g.at, z, -(g.from - 0.25)], [g.at, z, -(g.to + 0.25)]]
          : [[g.from - 0.25, z, -g.at], [g.to + 0.25, z, -g.at]]
      }
      lineWidth={1.6}
      depthTest={false}
      {...LINE}
    />
  ))
}

/** A frame around the selected item, with a round handle on the floor to turn it. */
function Selection() {
  const id = useCell((s) => s.selected)
  const item = useCell((s) => s.items.find((i) => i.id === s.selected))
  const place = useCell((s) => s.place)
  const dragging = useCell((s) => s.moving !== null)
  if (id === null || (!item && id !== ROBOT)) return null
  const it = item ?? { ...place, z: 0, size: [2 * STAND_RADIUS, 2 * STAND_RADIUS, STAND_HEIGHT] }
  const [w, d, h] = it.size
  const [x, y] = [w / 2 + 0.012, d / 2 + 0.012]
  const top = h + 0.012
  const ring = (at: number): [number, number, number][] => [[-x, at, -y], [x, at, -y], [x, at, y], [-x, at, y], [-x, at, -y]]
  const radius = Math.hypot(w, d) / 2 + 0.16
  const arc = Array.from({ length: 49 }, (_, i): [number, number, number] => {
    const a = (i / 48 - 0.5) * 1.1
    return [Math.cos(a) * radius, 0, Math.sin(a) * radius]
  })
  return (
    <group position={[it.x, it.z, -it.y]} rotation={[0, toRad(it.turn), 0]}>
      {item && (
        <>
          <Line layers={GUIDE_LAYER} points={ring(top)} lineWidth={1.6} {...LINE} />
          <Line layers={GUIDE_LAYER} points={ring(0.004)} lineWidth={1.6} {...LINE} />
          <Line
            layers={GUIDE_LAYER}
            segments
            points={[[-x, -y], [x, -y], [x, y], [-x, y]].flatMap(([a, b]): [number, number, number][] => [[a, 0, b], [a, top, b]])}
            lineWidth={1.6}
            {...LINE}
          />
        </>
      )}
      <group position={[0, 0.008 - it.z, 0]} visible={!dragging || item !== undefined}>
        <Line layers={GUIDE_LAYER} points={arc} lineWidth={3} depthTest={false} renderOrder={12} {...LINE} opacity={0.55} />
        <mesh layers={GUIDE_LAYER} position={[radius, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={13}>
          <circleGeometry args={[0.042, 32]} />
          <meshBasicMaterial color="#ffffff" transparent depthTest={false} toneMapped={false} />
        </mesh>
        <mesh layers={GUIDE_LAYER} position={[radius, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={14}>
          <circleGeometry args={[0.031, 32]} />
          <meshBasicMaterial color={colors.accent} transparent depthTest={false} toneMapped={false} />
        </mesh>
        <mesh
          layers={GUIDE_LAYER}
          position={[radius, 0.02, 0]}
          onPointerDown={(e) => {
            if (e.button !== 0 || useCell.getState().view === '2d') return
            e.stopPropagation()
            startTurn(id, e.nativeEvent)
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <sphereGeometry args={[0.09, 12, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
    </group>
  )
}
