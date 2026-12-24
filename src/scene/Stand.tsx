import { useMemo } from 'react'
import { Vector2 } from 'three'
import { STAND_HEIGHT } from '../state/store.ts'

const PLATE = 0.02
const paint = <meshStandardMaterial color="#5b6065" roughness={0.48} metalness={0.05} />
const steel = <meshStandardMaterial color="#b4b8bb" roughness={0.34} metalness={0.75} />

/** Outline of a disc with a small bevel, for a lathe. */
const disc = (radius: number, height: number, bevel = 0.003) =>
  [
    [0, 0], [radius - bevel, 0], [radius, bevel], [radius, height - bevel], [radius - bevel, height], [0, height],
  ].map(([x, y]) => new Vector2(x, y))

function Bolts({ radius, y, count, size }: { radius: number; y: number; count: number; size: number }) {
  return Array.from({ length: count }, (_, i) => {
    const a = ((i + 0.5) / count) * Math.PI * 2
    return (
      <mesh key={i} position={[Math.cos(a) * radius, y + size * 0.3, Math.sin(a) * radius]} castShadow receiveShadow>
        <cylinderGeometry args={[size, size, size * 0.6, 6]} />
        {steel}
      </mesh>
    )
  })
}

/** Generic steel stand, with its top at the robot base. */
export function Stand() {
  const foot = useMemo(() => disc(0.25, PLATE), [])
  const top = useMemo(() => disc(0.215, PLATE), [])
  // The column flares into both plates, like a weld collar.
  const column = useMemo(() => {
    const [r, flare, h] = [0.094, 0.02, STAND_HEIGHT - 2 * PLATE]
    const curve = Array.from({ length: 9 }, (_, i) => {
      const t = (i / 8) * (Math.PI / 2)
      return [r + flare * (1 - Math.sin(t)), flare * (1 - Math.cos(t))]
    })
    return [...curve, ...curve.map(([x, y]) => [x, h - y]).reverse()].map(([x, y]) => new Vector2(x, y))
  }, [])
  return (
    <group>
      <mesh castShadow receiveShadow>
        <latheGeometry args={[foot, 96]} />
        {paint}
      </mesh>
      <mesh position={[0, PLATE, 0]} castShadow receiveShadow>
        <latheGeometry args={[column, 96]} />
        {paint}
      </mesh>
      <mesh position={[0, STAND_HEIGHT - PLATE, 0]} castShadow receiveShadow>
        <latheGeometry args={[top, 96]} />
        {steel}
      </mesh>
      <Bolts radius={0.215} y={PLATE} count={8} size={0.013} />
    </group>
  )
}
