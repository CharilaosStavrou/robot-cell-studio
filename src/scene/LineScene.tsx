/** What only a production line has: the door, the belts that run, the sensor, and the many parts on their way. */
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { Suspense, lazy, useLayoutEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Material } from 'three'
import type { Kit } from '../cell/acts.ts'
import type { Place } from '../cell/check.ts'
import { BELT, CNC, DOOR, HOOD, humanoidOf, itemName } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { beltLength, laidFor, lineBase, stopOn } from '../cell/line.ts'
import type { Line } from '../cell/line.ts'
import type { LineFrame } from '../cell/lineFrame.ts'
import { breaks } from '../cell/faults.ts'
import { secs } from '../cell/secs.ts'
import { toRad } from '../kinematics/math.ts'
import { useCell } from '../state/cell.ts'
import { lineNow, useLine } from '../state/line.ts'
import { usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { catalog } from '../robots/catalog.ts'
import { Block, Part, Raw, Slab, Tube, m } from './ItemShapes.tsx'

const glass = new MeshStandardMaterial({ color: '#1b2329', roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.5, depthWrite: false })
const beam = new MeshBasicMaterial({ color: '#e0443e', transparent: true, opacity: 0.55, toneMapped: false })
const lamp = (color: string) => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.4 })
const lamps = { run: lamp('#2f9e62'), wait: lamp('#e0a11b'), down: lamp('#c42a1b'), off: new MeshStandardMaterial({ color: '#c9ced2', roughness: 0.4 }) }
const light = new MeshBasicMaterial({ color: '#f6fbff', toneMapped: false })
const cleat = new MeshStandardMaterial({ color: '#4d5257', roughness: 0.8 })

/** Where the moment on screen comes from: the open cell, or a cell that is only shown. */
export interface LineSource {
  now: () => LineFrame | null
}
const Repairs = lazy(() => import('./Repairs.tsx').then((m) => ({ default: m.Repairs })))
/** Pixels at the top of the open cell that the buttons cover. */
const HEADER = 74
const open: LineSource = { now: lineNow }

export function LineScene() {
  const shown = useCell((s) => s.teachOpen && s.teachTab === 'line')
  const { line, items, place } = useCell()
  const kit = useLine((s) => s.kit)
  const arm = useStudio((s) => catalog[s.robotId].short ?? catalog[s.robotId].name)
  const me = line?.by && humanoidOf(items)
  const base = useMemo(() => (line ? lineBase(line, items, place) : []), [line, items, place])
  if (!shown || !line) return null
  return (
    <>
      <LineParts line={line} base={base} place={place} kit={kit} source={open} robot={me ? itemName(me) : arm} top={HEADER} />
      <PalletAway line={line} items={base} />
    </>
  )
}

/** `robot` is the name of whoever does the line. */
export function LineParts({ line, base, place, kit, source, robot, top = 0 }: { line: Line; base: Item[]; place: Place; kit: Kit | null; source: LineSource; robot: string; top?: number }) {
  return (
    <>
      {base.map((i) => {
        if (i.id === line.machine) return <At key={i.id} item={i}><Front item={i} source={source} /></At>
        if (i.kind === 'conveyor' && (i.id === line.from || i.id === line.to)) return <At key={i.id} item={i}><Belt item={i} line={line} source={source} stop={i.id === line.from ? stopOn(line, i, place).x : null} /></At>
        return null
      })}
      {kit && <Parts line={line} items={base} kit={kit} source={source} />}
      {breaks(line.faults) && (
        <Suspense fallback={null}>
          <Repairs place={place} source={source} robot={robot} top={top} />
        </Suspense>
      )}
    </>
  )
}

const At = ({ item, children }: { item: Item; children: ReactNode }) => (
  <group position={[item.x, item.z, -item.y]} rotation={[0, toRad(item.turn), 0]}>
    {children}
  </group>
)

const broken = (f: LineFrame, who: 'machine' | 'from' | 'to') => f.repairs.some((r) => r.who === who)

/** The automatic door slides behind the panel on the right. Lamp, light and tool show what the machine does. */
function Front({ item: { size: [w, d, h] }, source }: { item: Item; source: LineSource }) {
  const { wall, column, roof, back, spindle, drop } = CNC
  const p = CNC.plinth * h
  const tall = h - roof - p
  const [left, right] = [-w / 2 + wall, w / 2 - column]
  const count = Math.ceil((right - left) / (column - 0.02))
  const wide = (right - left) / count
  const deep = (DOOR - 0.006) / count
  const panels = useRef<Group>(null)
  const quill = useRef<Group>(null)
  const tool = useRef<Group>(null)
  const top = useRef<Mesh>(null)
  const head = h - roof - drop
  useFrame(() => {
    const f = source.now()
    const door = f?.items.find((i) => i.door !== undefined)?.door ?? 1
    const edge = left + door * (right - left)
    panels.current?.children.forEach((g, i) => (g.position.x = Math.max(edge, left + i * wide) + wide / 2))
    if (top.current) top.current.material = !f ? lamps.off : broken(f, 'machine') ? lamps.down : f.cutting !== null ? lamps.run : lamps.wait
    if (!quill.current || !tool.current) return
    const part = f?.inside
    const u = f?.cutting ?? null
    quill.current.visible = u !== null && part != null
    if (u === null || !part) return
    // Down, along the part and across it, and up again.
    const down = Math.min(1, u / 0.08, (1 - u) / 0.08)
    const reach = (head - p - part.size[2] + 0.004) * down * down * (3 - 2 * down)
    const time = f!.ran.machine
    quill.current.children[0].scale.y = Math.max(0.01, reach - 0.05)
    tool.current.position.y = -reach
    tool.current.rotation.y = time * 21
    quill.current.position.x = (left + right) / 2 + Math.sin(time * 1.3) * part.size[0] * 0.3 * down
    quill.current.position.z = back / 2 + Math.sin(time * 0.47) * part.size[1] * 0.25 * down
  }, -1)
  return (
    <>
      <group ref={panels}>
        {Array.from({ length: count }, (_, i) => (
          <group key={i} position={[right + wide / 2, p + tall / 2, d / 2 - 0.003 - deep * (i + 0.5)]}>
            <mesh material={glass}>
              <boxGeometry args={[wide - 0.03, tall - 0.06, deep * 0.4]} />
            </mesh>
            {[-1, 1].map((s) => (
              <group key={s}>
                <Slab at={[s * (wide / 2 - 0.01), 0, 0]} size={[0.02, tall - 0.004, deep * 0.8]} mat={m.cabinetDark} r={0.001} />
                <Slab at={[0, s * (tall / 2 - 0.016), 0]} size={[wide, 0.028, deep * 0.8]} mat={m.cabinetDark} r={0.001} />
              </group>
            ))}
          </group>
        ))}
      </group>
      <Slab at={[(left + right) / 2, h - roof - 0.008, d / 2 - 0.12]} size={[(right - left) * 0.7, 0.012, 0.04]} mat={light} />
      <group ref={quill} position={[(left + right) / 2, head, back / 2]} visible={false}>
        <group>
          <Tube at={[0, -0.5, 0]} length={1} radius={spindle * 0.24} mat={m.roller} />
        </group>
        <group ref={tool}>
          <Tube at={[0, 0.035, 0]} length={0.04} radius={0.022} mat={m.cabinetDark} />
          <Tube at={[0, 0.008, 0]} length={0.016} radius={0.016} mat={m.steel} />
          <Slab at={[0.01, 0.008, 0]} size={[0.02, 0.015, 0.006]} mat={m.roller} r={0.001} />
        </group>
      </group>
      <Tube at={[w / 2 - 0.14, h + 0.05, d / 2 - 0.14]} length={0.1} radius={0.012} mat={m.alu} />
      <mesh ref={top} position={[w / 2 - 0.14, h + 0.14, d / 2 - 0.14]} material={lamps.off} castShadow>
        <cylinderGeometry args={[0.03, 0.03, 0.08, 28]} />
      </mesh>
    </>
  )
}

const CLEAT = 0.16
/** The belt runs, a tunnel hides where it comes from or goes to, and a sensor stops the first part. */
function Belt({ item, line, stop, source }: { item: Item; line: Line; stop: number | null; source: LineSource }) {
  const [w, d, h] = item.size
  const inside = d - 0.062
  const count = Math.floor((w - BELT.deep) / CLEAT)
  const cleats = useRef<InstancedMesh>(null)
  const led = useRef<Mesh>(null)
  const end = item.id === line.from ? 'from' : 'to'
  useFrame(() => {
    const f = source.now()
    if (cleats.current) {
      const moved = f ? (f.ran[end] * line.belt.speed) % CLEAT : 0
      for (let i = 0; i < count; i++) cleats.current.setMatrixAt(i, matrix.makeTranslation(-w / 2 + BELT.deep / 2 + i * CLEAT + moved, h + 0.0004, 0))
      cleats.current.instanceMatrix.needsUpdate = true
    }
    if (led.current) led.current.material = !f ? lamps.off : broken(f, end) ? lamps.down : f.sensor ? lamps.wait : lamps.run
  })
  const { hood } = item
  const reach = stop === null ? 0 : stop + beltLength(line.part, laidFor(line)) / 2
  const [x0, x1] = hood?.end === 'in' ? [-w / 2, -w / 2 + HOOD.length] : [w / 2 - HOOD.length, w / 2]
  const [y, tall] = [Math.min(0.05, line.part.size[2] / 2 + 0.01), hood?.height ?? 0]
  return (
    <>
      <instancedMesh key={count} ref={cleats} args={[undefined, undefined, count]} material={cleat} receiveShadow frustumCulled={false}>
        <boxGeometry args={[0.012, 0.0012, inside]} />
      </instancedMesh>
      {hood && (
        <>
          {[-1, 1].map((s) => (
            <Slab key={s} at={[(x0 + x1) / 2, h + tall / 2, s * (d / 2 - HOOD.wall / 2)]} size={[HOOD.length, tall, HOOD.wall]} mat={m.cabinet} r={0.003} />
          ))}
          <Slab at={[(x0 + x1) / 2, h + tall - HOOD.wall / 2, 0]} size={[HOOD.length, HOOD.wall, d]} mat={m.cabinet} r={0.003} />
          {/* Dark strips close the outer end, so parts come out of the shade. */}
          {Array.from({ length: 6 }, (_, i) => (
            <Slab key={i} at={[hood.end === 'in' ? x0 + 0.004 : x1 - 0.004, h + tall / 2, (i - 2.5) * (inside / 6)]} size={[0.004, tall - 0.02, inside / 6 - 0.004]} mat={m.rubber} r={0.001} />
          ))}
        </>
      )}
      {stop !== null && (
        <>
          {/* The stop in front of the part, and the light barrier across the belt. */}
          <Slab at={[reach + 0.012, h + 0.009, 0]} size={[0.012, 0.018, inside * 0.7]} mat={m.yellow} r={0.003} />
          {[-1, 1].map((s) => (
            <group key={s} position={[reach - 0.012, 0, s * (d / 2 + 0.016)]}>
              <Slab at={[0, h + y / 2 - 0.03, 0]} size={[0.022, y + 0.1, 0.02]} mat={m.dark} />
              <Slab at={[0, h + y + 0.028, 0]} size={[0.024, 0.024, 0.022]} mat={m.dark} />
            </group>
          ))}
          <mesh ref={led} position={[reach - 0.012, h + y + 0.044, d / 2 + 0.016]} material={lamps.off}>
            <cylinderGeometry args={[0.008, 0.008, 0.01, 16]} />
          </mesh>
          <mesh position={[reach - 0.012, h + y, 0]} material={beam}>
            <boxGeometry args={[0.0022, 0.0022, d + 0.02]} />
          </mesh>
        </>
      )}
    </>
  )
}

const matrix = new Matrix4()
const [spot, turn, one, up] = [new Vector3(), new Quaternion(), new Vector3(1, 1, 1), new Vector3(0, 1, 0)]

/** All parts of the line. Each look is drawn once for all parts that have it. */
function Parts({ line, items, kit, source }: { line: Line; items: Item[]; kit: Kit; source: LineSource }) {
  const { size, make } = line.part
  const machine = line.machine !== null
  const length = items.reduce((sum, i) => sum + (i.id === line.from || i.id === line.to ? i.size[0] : 0), 0)
  const room = Math.ceil(length / kit.layout.pitch) + kit.layout.stack.length + 2 * kit.layout.top.length + 8
  const id = `${room} ${size.join()} ${make}`
  return machine ? (
    <>
      <Pool key={`raw ${id}`} room={room} stage="raw" source={source}>
        <Raw size={size} />
      </Pool>
      <Pool key={`done ${id}`} room={room} stage="finished" source={source}>
        <Block size={size} />
      </Pool>
    </>
  ) : (
    <Pool key={id} room={room} source={source}>
      <Part size={size} make={make} />
    </Pool>
  )
}

function Pool({ room, stage, source, children }: { room: number; stage?: Item['stage']; source: LineSource; children: ReactNode }) {
  const model = useRef<Group>(null)
  const out = useRef<Group>(null)
  const pool = useRef<{ mesh: InstancedMesh; local: Matrix4 }[]>([])
  useLayoutEffect(() => {
    const root = model.current!
    root.updateMatrixWorld(true)
    const back = root.matrixWorld.clone().invert()
    const into = out.current!
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return
      const mesh = new InstancedMesh(o.geometry, o.material as Material, room)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.count = 0
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      into.add(mesh)
      pool.current.push({ mesh, local: back.clone().multiply(o.matrixWorld) })
    })
    return () => {
      for (const { mesh } of pool.current) {
        into.remove(mesh)
        mesh.dispose()
      }
      pool.current = []
    }
  }, [room])
  useFrame(() => {
    const f = source.now()
    let n = 0
    for (const item of f?.items ?? []) {
      if (n >= room) break
      if (!item.id.startsWith('part-') || item.stage !== stage) continue
      const held = f!.held?.id === item.id ? f!.held : f!.carried?.id === item.id ? f!.carried : null
      if (held) {
        const { pos, quat } = held
        spot.set(pos[0], pos[2], -pos[1])
        turn.set(quat[0], quat[2], -quat[1], quat[3])
      } else {
        spot.set(item.x, item.z, -item.y)
        turn.setFromAxisAngle(up, toRad(item.turn))
      }
      const at = matrix.compose(spot, turn, one)
      for (const { mesh, local } of pool.current) mesh.setMatrixAt(n, placed.multiplyMatrices(at, local))
      n++
    }
    for (const { mesh } of pool.current) {
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
    }
    // Before the floor draws its mirror picture, or that would show where they were a frame ago.
  }, -1)
  return (
    <>
      <group ref={model} visible={false}>
        {children}
      </group>
      <group ref={out} />
    </>
  )
}
const placed = new Matrix4()

/** Says why the pallet is gone for a while. */
function PalletAway({ line, items }: { line: Line; items: Item[] }) {
  const left = usePlay(() => {
    const change = lineNow()?.change ?? null
    return change === null ? null : Math.round(change)
  })
  const flat = useCell((s) => s.view === '2d')
  const to = items.find((i) => i.id === line.to)
  if (left === null || flat || !to) return null
  return (
    <Html position={[to.x, to.z + 0.12, -to.y]} center zIndexRange={[1, 0]} pointerEvents="none">
      <span className="stop-mark">
        {itemName(to)} is being changed: {secs(left)}
      </span>
    </Html>
  )
}
