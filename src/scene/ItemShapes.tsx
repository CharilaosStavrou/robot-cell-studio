/** How each kind of item looks. Local frame: X along the width, Y up, the front faces +Z. */
import { Suspense, lazy, useLayoutEffect, useMemo, useRef } from 'react'
import { Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { InstancedMesh, Material } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BELT, CNC, TABLE, conveyorLegs } from '../cell/items.ts'
import type { Item, Kind } from '../cell/items.ts'
import { loadEngine } from '../cell/walker.ts'
import type { BodyPose } from '../humanoid/body.ts'
import { mobile } from '../robots/models.ts'
import { createRig } from './rig.ts'
import { useModel } from './useModel.ts'

const paint = (color: string, roughness: number, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness })
export const m = {
  alu: paint('#aeb4b9', 0.42, 0.35),
  steel: paint('#5b6065', 0.48, 0.05),
  top: paint('#dccbb0', 0.55),
  dark: paint('#2e3236', 0.55, 0.1),
  belt: paint('#3a3e42', 0.82),
  roller: paint('#9ca2a7', 0.36, 0.5),
  wood: paint('#c9a676', 0.85),
  woodDark: paint('#b58f60', 0.88),
  card: paint('#c79c69', 0.88),
  tape: paint('#e3cda6', 0.42),
  yellow: paint('#efb21a', 0.45),
  wire: paint('#4a5056', 0.5, 0.35),
  cabinet: paint('#e6e8e9', 0.42),
  cabinetDark: paint('#59626b', 0.45, 0.05),
  inside: paint('#8d949a', 0.5, 0.3),
  screen: paint('#14181c', 0.18, 0.1),
  green: new MeshStandardMaterial({ color: '#2f9e62', emissive: '#2f9e62', emissiveIntensity: 0.7, roughness: 0.4 }),
  rubber: paint('#1f2225', 0.75),
  block: paint('#b4babf', 0.34, 0.75),
  bore: paint('#3b4147', 0.5, 0.4),
  /** A sawn piece of steel, before the machine. */
  raw: paint('#6a605a', 0.85, 0.3),
  rawEnd: paint('#8a7f76', 0.7, 0.35),
  crate: paint('#3d6480', 0.6),
  crateDark: paint('#2f5069', 0.65),
}

type P3 = [number, number, number]

/** A box with softly broken edges, so light catches them. */
export function Slab({ at, size, mat, r = 0.004, turn = 0 }: { at: P3; size: P3; mat: Material; r?: number; turn?: number }) {
  const [w, h, d] = size
  const geometry = useMemo(
    () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.45, h * 0.45, d * 0.45)),
    [w, h, d, r],
  )
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={mat} position={at} rotation={[0, turn, 0]} castShadow receiveShadow />
}

export function Tube({ at, length, radius, mat, along = 'y' }: { at: P3; length: number; radius: number; mat: Material; along?: 'x' | 'y' | 'z' }) {
  const turn: P3 = along === 'x' ? [0, 0, Math.PI / 2] : along === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]
  return (
    <mesh position={at} rotation={turn} material={mat} castShadow receiveShadow>
      <cylinderGeometry args={[radius, radius, length, 28]} />
    </mesh>
  )
}

export interface Shape {
  size: Item['size']
  make?: Item['make']
}

function Table({ size: [w, d, h] }: Shape) {
  const { top, leg } = TABLE
  const [x, z] = [w / 2 - leg / 2, d / 2 - leg / 2]
  const under = h - top
  return (
    <>
      <Slab at={[0, h - top / 2, 0]} size={[w, top, d]} mat={m.top} r={0.006} />
      {[-x, x].flatMap((lx) =>
        [-z, z].map((lz) => (
          <group key={`${lx}${lz}`}>
            <Slab at={[lx, under / 2 + 0.01, lz]} size={[leg, under - 0.02, leg]} mat={m.alu} />
            <Tube at={[lx, 0.01, lz]} length={0.02} radius={0.028} mat={m.rubber} />
          </group>
        )),
      )}
      {[-z, z].map((lz) => (
        <Slab key={lz} at={[0, under - 0.03, lz]} size={[w - 2 * leg, 0.06, 0.03]} mat={m.alu} />
      ))}
      {[-x, x].map((lx) => (
        <Slab key={lx} at={[lx, under - 0.03, 0]} size={[0.03, 0.06, d - 2 * leg]} mat={m.alu} />
      ))}
    </>
  )
}

function Conveyor({ size: [w, d, h] }: Shape) {
  const deep = BELT.deep
  const y = h - deep / 2
  const rail = 0.025
  const r = deep / 2 - 0.012
  return (
    <>
      <Slab at={[0, y, 0]} size={[w - 2 * r - 0.01, 2 * r, d - 2 * rail - 0.012]} mat={m.belt} r={0.002} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Tube at={[s * (w / 2 - r - 0.006), y, 0]} length={d - 2 * rail - 0.012} radius={r} mat={m.belt} along="z" />
          <Slab at={[0, y, s * (d / 2 - rail / 2)]} size={[w, deep, rail]} mat={m.alu} />
          <Tube at={[s * (w / 2 - r - 0.006), y, 0]} length={d + 0.004} radius={0.014} mat={m.dark} along="z" />
        </group>
      ))}
      {conveyorLegs(w).map((x) => (
        <group key={x}>
          {[-1, 1].map((s) => (
            <group key={s}>
              <Slab at={[x, (h - deep) / 2 + 0.01, s * (d / 2 - BELT.leg / 2)]} size={[BELT.leg, h - deep - 0.02, BELT.leg]} mat={m.steel} />
              <Tube at={[x, 0.01, s * (d / 2 - BELT.leg / 2)]} length={0.02} radius={0.03} mat={m.rubber} />
            </group>
          ))}
          <Slab at={[x, (h - deep) * 0.3, 0]} size={[0.03, 0.04, d - 2 * BELT.leg]} mat={m.steel} />
        </group>
      ))}
      <Slab at={[0, h - deep - 0.05, 0]} size={[0.24, 0.1, Math.min(0.2, d * 0.6)]} mat={m.dark} r={0.012} />
    </>
  )
}

function Pallet({ size: [w, d, h] }: Shape) {
  const board = 0.022
  const tall = h - 2 * board - 0.022
  const top = [0.145, 0.1, 0.145, 0.1, 0.145]
  const gap = (d - top.reduce((a, b) => a + b)) / 4
  let z = -d / 2
  return (
    <>
      {top.map((width, i) => {
        const at = z + width / 2
        z += width + gap
        return <Slab key={i} at={[0, h - board / 2, at]} size={[w, board, width]} mat={i % 2 ? m.woodDark : m.wood} r={0.003} />
      })}
      {[-1, 0, 1].map((s) => (
        <group key={s}>
          <Slab at={[s * (w / 2 - 0.0725), h - board * 1.5, 0]} size={[0.145, board, d]} mat={m.wood} r={0.003} />
          <Slab at={[0, board / 2, s * (d / 2 - 0.05)]} size={[w, board, 0.1]} mat={m.woodDark} r={0.003} />
          {[-1, 0, 1].map((t) => (
            <Slab key={t} at={[s * (w / 2 - 0.0725), board + tall / 2, t * (d / 2 - 0.05)]} size={[0.145, tall, 0.1]} mat={m.woodDark} r={0.003} />
          ))}
        </group>
      ))}
    </>
  )
}

export function Part(shape: Shape) {
  const Look = shape.make === 'metal' ? Block : shape.make === 'crate' ? Crate : Carton
  return <Look {...shape} />
}

/** A machined block with two bores. */
export function Block({ size: [w, d, h] }: Shape) {
  const r = Math.min(w * 0.13, d * 0.24)
  return (
    <>
      <Slab at={[0, h / 2, 0]} size={[w, h, d]} mat={m.block} r={0.004} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Tube at={[s * w * 0.27, h + 0.0003, 0]} length={0.0012} radius={r} mat={m.roller} />
          <Tube at={[s * w * 0.27, h + 0.0008, 0]} length={0.0012} radius={r * 0.72} mat={m.bore} />
        </group>
      ))}
    </>
  )
}

/** The same block before the machine has worked on it: dark, sawn to length, no bores. */
export function Raw({ size: [w, d, h] }: Shape) {
  return (
    <>
      <Slab at={[0, h / 2, 0]} size={[w - 0.003, h, d]} mat={m.raw} r={0.0025} />
      {[-1, 1].map((s) => (
        <Slab key={s} at={[(s * (w - 0.003)) / 2, h / 2, 0]} size={[0.003, h - 0.005, d - 0.005]} mat={m.rawEnd} r={0.001} />
      ))}
    </>
  )
}

/** A closed plastic crate with ribs and hand holds. */
function Crate({ size: [w, d, h] }: Shape) {
  const rim = Math.min(0.03, h * 0.2)
  const t = 0.006
  const ribs = (length: number) => {
    const n = Math.max(2, Math.round(length / 0.1))
    return Array.from({ length: n - 1 }, (_, i) => -length / 2 + (length * (i + 1)) / n)
  }
  const tall = h - rim
  return (
    <>
      <Slab at={[0, tall / 2, 0]} size={[w - 2 * t, tall, d - 2 * t]} mat={m.crate} r={0.006} />
      <Slab at={[0, h - rim / 2, 0]} size={[w, rim, d]} mat={m.crateDark} r={0.006} />
      {[-1, 1].map((s) => (
        <group key={s}>
          {ribs(w).map((x) => (
            <Slab key={x} at={[x, tall / 2, s * (d / 2 - t / 2)]} size={[0.008, tall, t]} mat={m.crate} r={0.002} />
          ))}
          <Slab at={[s * (w / 2 - t + 0.0005), tall * 0.72, 0]} size={[0.004, Math.min(0.035, tall * 0.25), d * 0.38]} mat={m.dark} r={0.002} />
        </group>
      ))}
    </>
  )
}

function Carton({ size: [w, d, h] }: Shape) {
  const band = Math.min(0.05, d * 0.3)
  const drop = Math.min(0.05, h * 0.35)
  const e = 0.0006
  return (
    <>
      <Slab at={[0, h / 2, 0]} size={[w, h, d]} mat={m.card} r={0.003} />
      <Slab at={[0, h, 0]} size={[w - 0.004, 2 * e, band]} mat={m.tape} />
      {[-1, 1].map((s) => (
        <Slab key={s} at={[(s * w) / 2, h - drop / 2 - 0.002, 0]} size={[2 * e, drop, band]} mat={m.tape} />
      ))}
    </>
  )
}

const quat = new Quaternion()
const lying = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)

function Fence({ size: [w, d, h] }: Shape) {
  const wires = useRef<InstancedMesh>(null)
  const [low, inner] = [0.14, w - 2 * d]
  const tall = h - low - 0.03
  const up = Math.max(1, Math.round(inner / 0.05))
  const across = Math.max(1, Math.round(tall / 0.2))
  const count = up + across
  useLayoutEffect(() => {
    if (!wires.current) return
    const matrix = new Matrix4()
    for (let i = 0; i < up; i++) {
      const x = -inner / 2 + (inner * (i + 0.5)) / up
      wires.current.setMatrixAt(i, matrix.compose(new Vector3(x, low + tall / 2, 0), quat, new Vector3(1, tall, 1)))
    }
    for (let i = 0; i < across; i++) {
      const y = low + (tall * (i + 0.5)) / across
      wires.current.setMatrixAt(up + i, matrix.compose(new Vector3(0, y, 0.004), lying, new Vector3(1, inner, 1)))
    }
    wires.current.instanceMatrix.needsUpdate = true
    wires.current.computeBoundingSphere()
  }, [up, across, inner, tall])
  return (
    <>
      {[-1, 1].map((s) => (
        <group key={s}>
          <Slab at={[s * (w / 2 - d / 2), h / 2, 0]} size={[d, h, d]} mat={m.yellow} />
          <Slab at={[0, s > 0 ? h - 0.03 : low, 0]} size={[inner, 0.022, 0.022]} mat={m.wire} />
        </group>
      ))}
      <instancedMesh key={count} ref={wires} args={[undefined, undefined, count]} material={m.wire} castShadow receiveShadow>
        <cylinderGeometry args={[0.0022, 0.0022, 1, 6]} />
      </instancedMesh>
      {/* Wire is hard to hit with a pointer, so an invisible sheet catches it. */}
      <mesh position={[0, h / 2, 0]}>
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
    </>
  )
}

function Machine({ size: [w, d, h] }: Shape) {
  const { wall, column, roof, back, spindle, drop } = CNC
  const p = CNC.plinth * h
  const open = h - roof - p
  const mid = p + open / 2
  const front = d / 2
  const [left, right] = [-w / 2 + wall, w / 2 - column]
  const cx = (left + right) / 2
  const deep = d - back
  const cz = back / 2
  return (
    <>
      <Slab at={[0, 0.05, 0]} size={[w - 0.06, 0.1, d - 0.06]} mat={m.dark} />
      <Slab at={[0, 0.1 + (p - 0.1) / 2, 0]} size={[w, p - 0.1, d]} mat={m.cabinet} r={0.018} />
      <Slab at={[0, mid, -d / 2 + back / 2]} size={[w, open + 0.02, back]} mat={m.cabinet} r={0.012} />
      <Slab at={[-w / 2 + wall / 2, mid, cz]} size={[wall, open + 0.02, deep]} mat={m.cabinet} r={0.012} />
      <Slab at={[w / 2 - column / 2, mid, cz]} size={[column, open + 0.02, deep]} mat={m.cabinet} r={0.012} />
      <Slab at={[0, h - roof / 2, 0]} size={[w, roof, d]} mat={m.cabinet} r={0.018} />
      {/* A dark band ties the front together; the door has slid away behind it. */}
      <Slab at={[cx, h - roof + 0.035, front]} size={[right - left + 0.05, 0.07, 0.012]} mat={m.cabinetDark} />
      <Slab at={[cx, p - 0.03, front]} size={[right - left + 0.05, 0.06, 0.012]} mat={m.cabinetDark} />
      {/* Inside: a lining, the table with its slots, and the spindle. */}
      <Slab at={[cx, mid, -d / 2 + back + 0.004]} size={[right - left, open, 0.008]} mat={m.inside} />
      <Slab at={[cx, p + 0.004, cz]} size={[right - left, 0.008, deep - 0.02]} mat={m.inside} />
      {[-0.3, -0.1, 0.1, 0.3].map((k) => (
        <Slab key={k} at={[cx, p + 0.0085, cz + k * deep]} size={[(right - left) * 0.8, 0.003, 0.014]} mat={m.dark} r={0.001} />
      ))}
      <Tube at={[cx, h - roof - drop * 0.3, cz]} length={drop * 0.6} radius={spindle / 2} mat={m.cabinetDark} />
      <Tube at={[cx, h - roof - drop * 0.8, cz]} length={drop * 0.4} radius={spindle * 0.3} mat={m.roller} />
      {/* Operator panel */}
      <Slab at={[w / 2 - column / 2, mid + 0.12, front + 0.004]} size={[column - 0.09, 0.2, 0.014]} mat={m.screen} r={0.01} />
      <Slab at={[w / 2 - column / 2, mid - 0.09, front + 0.004]} size={[column - 0.09, 0.13, 0.014]} mat={m.cabinetDark} r={0.01} />
      <Tube at={[w / 2 - column / 2 - 0.06, mid - 0.09, front + 0.016]} length={0.018} radius={0.017} mat={m.green} along="z" />
      <Tube at={[w / 2 - column / 2 + 0.06, mid - 0.09, front + 0.016]} length={0.018} radius={0.017} mat={m.yellow} along="z" />
    </>
  )
}

/** The footprint of the MiR model is not centred on its frame. */
const mirCenter = (() => {
  const points = mobile.links[1].shapes.concat(mobile.links[0].shapes).flat()
  const xs = points.map((p) => p[0])
  return (Math.min(...xs) + Math.max(...xs)) / 2 || 0
})()

function MobileRobot({ size: [w, d, h] }: Shape) {
  const scene = useModel('mir250')
  const rig = useMemo(() => scene && createRig(scene, mobile), [scene])
  if (!rig) return <Slab at={[0, h / 2, 0]} size={[w, h - 0.06, d]} mat={m.dark} r={0.05} />
  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[-mirCenter, 0, 0]}>
      <primitive object={rig.base} />
    </group>
  )
}

/** A cabinet with a slot for each spare battery and a charger in it. Drawn for this app, after no product. */
function Station({ size: [w, d, h] }: Shape) {
  const front = d / 2
  const slots = 4
  const wide = (w - 0.12) / slots
  return (
    <>
      <Slab at={[0, 0.03, 0]} size={[w - 0.05, 0.06, d - 0.05]} mat={m.dark} />
      <Slab at={[0, 0.06 + (h - 0.06) / 2, 0]} size={[w, h - 0.06, d]} mat={m.cabinet} r={0.018} />
      <Slab at={[0, h * 0.56, front - 0.002]} size={[w - 0.08, 0.27, 0.012]} mat={m.inside} />
      {Array.from({ length: slots }, (_, i) => {
        const x = -w / 2 + 0.06 + wide * (i + 0.5)
        return (
          <group key={i}>
            <Slab at={[x, h * 0.56, front + 0.006]} size={[wide - 0.014, 0.24, 0.022]} mat={m.cabinetDark} r={0.006} />
            <Slab at={[x, h * 0.56 + 0.035, front + 0.024]} size={[wide * 0.5, 0.018, 0.018]} mat={m.dark} r={0.004} />
            <Slab at={[x, h * 0.56 - 0.085, front + 0.018]} size={[wide * 0.4, 0.008, 0.002]} mat={i < 3 ? m.green : m.yellow} r={0.0005} />
          </group>
        )
      })}
      <Slab at={[0, h - 0.13, front + 0.003]} size={[w * 0.46, 0.1, 0.01]} mat={m.screen} r={0.008} />
      <Slab at={[0, h * 0.2, front + 0.003]} size={[w - 0.14, h * 0.16, 0.006]} mat={m.cabinetDark} r={0.004} />
      {[-1, 0, 1].map((k) => (
        <Slab key={k} at={[0, h * 0.2 + k * 0.04, front + 0.007]} size={[w - 0.2, 0.008, 0.004]} mat={m.dark} r={0.001} />
      ))}
    </>
  )
}

/** Its model and everything that moves it are loaded only when a cell has a humanoid. */
const Figure = lazy(() => Promise.all([import('./Humanoid.tsx'), loadEngine()]).then(([m]) => m))
export function Humanoid({ id, size: [d, w, h], pose }: Pick<Shape, 'size'> & { id: 'apollo' | 'g1'; pose?: () => BodyPose | null | undefined }) {
  return (
    <Suspense fallback={<Slab at={[0, h / 2, 0]} size={[d, h - 0.06, w]} mat={m.cabinetDark} r={0.08} />}>
      <Figure id={id} pose={pose} />
    </Suspense>
  )
}

export const shapes: Record<Kind, (p: Shape) => React.ReactNode> = {
  table: Table,
  conveyor: Conveyor,
  pallet: Pallet,
  box: Part,
  fence: Fence,
  cnc: Machine,
  mir: MobileRobot,
  apollo: (p) => <Humanoid id="apollo" size={p.size} />,
  g1: (p) => <Humanoid id="g1" size={p.size} />,
  battery: Station,
}
