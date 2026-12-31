import type { ThreeEvent } from '@react-three/fiber'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Group } from 'three'
import { ROBOT, STAND_HEIGHT, STAND_RADIUS } from '../cell/check.ts'
import { placedPart } from '../cell/fit.ts'
import { isHumanoid } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { itemsAfter } from '../cell/job.ts'
import { markOf } from '../cell/marks.ts'
import { toRad } from '../kinematics/math.ts'
import { useCell, useProblems } from '../state/cell.ts'
import { lineNow, useBlocker } from '../state/line.ts'
import { isPlaying, shownFrame, usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import { startDrag, startTurn } from './drag.ts'
import { Humanoid, shapes } from './ItemShapes.tsx'
import { LineScene } from './LineScene.tsx'
import { GUIDE_LAYER, colors } from './theme.ts'
import { tint } from './tint.ts'

export function Items() {
  const items = useCell((s) => s.items)
  const { bad } = useProblems()
  const playing = usePlay((s) => s.mode !== 'off')
  const blocker = useBlocker()
  const teaching = useCell((s) => s.teachOpen)
  return (
    <>
      {items.map((item) => (
        <Solid key={item.id} item={item} bad={!playing && (bad.has(item.id) || (teaching && item.id === blocker))} />
      ))}
      <Played />
      <LineScene />
      {!playing && (
        <>
          <Marks />
          <Ghost />
          <Goals />
          <Guides />
          <Selection />
        </>
      )}
    </>
  )
}

const groups = new Map<string, Group>()
const rest = (group: Group, item: Item) => {
  group.position.set(item.x, item.z, -item.y)
  group.rotation.set(0, toRad(item.turn), 0)
}
/** While the task plays, parts stand where it has put them, and one rides in the gripper. */
function Played() {
  const moved = useRef<Set<string>>(new Set())
  useFrame(() => {
    const frame = shownFrame()
    const plan = usePlay.getState().plan
    const line = lineNow()
    if (!frame || (!plan && !line)) {
      if (moved.current.size === 0) return
      for (const item of useCell.getState().items) {
        const group = groups.get(item.id)
        if (!group || !moved.current.has(item.id)) continue
        rest(group, item)
        group.visible = true
      }
      moved.current.clear()
      return
    }
    if (line) {
      // The parts of a line are drawn apart. Here are the things of the cell: what is not in the frame is away for now.
      const shown = new Map(line.items.map((i) => [i.id, i]))
      for (const [id, group] of groups) {
        const item = shown.get(id)
        if (line.walker?.id === id) {
          // Its body is placed in the cell, not on the spot where it stands in the setup.
          moved.current.add(id)
          group.position.set(0, 0, 0)
          group.rotation.set(0, 0, 0)
          continue
        }
        if (item && group.visible && item.kind !== 'mir') continue
        moved.current.add(id)
        group.visible = item !== undefined
        if (item) rest(group, item)
      }
      return
    }
    if (!plan) return
    // Without a mobile robot, only the parts of the task ever move.
    const ids = plan.mir ? frame.items.flatMap((i) => (i.kind === 'box' || i.id === plan.mir!.id ? i.id : [])) : plan.loads.map((l) => l.id)
    if (frame.walker) {
      // Its body is placed in the cell, not on the spot where it began.
      const group = groups.get(frame.walker.id)
      moved.current.add(frame.walker.id)
      group?.position.set(0, 0, 0)
      group?.rotation.set(0, 0, 0)
    }
    for (const id of ids) {
      const group = groups.get(id)
      const item = frame.items.find((i) => i.id === id)
      if (!group || !item) continue
      moved.current.add(id)
      const held = frame.held?.id === id ? frame.held : frame.carried?.id === id ? frame.carried : null
      if (!held) {
        rest(group, item)
        continue
      }
      // From the cell, where Z is up, to the scene, where Y is up.
      const { pos, quat } = held
      group.position.set(pos[0], pos[2], -pos[1])
      group.quaternion.set(quat[0], quat[2], -quat[1], quat[3])
    }
  }, -1)
  return null
}

/** Where the parts of the task will stand, and the part whose destination is being chosen. */
function Goals() {
  const open = useCell((s) => s.teachOpen)
  const items = useCell((s) => s.items)
  const moves = useCell((s) => s.job.moves)
  const draft = useCell((s) => s.items.find((i) => i.id === s.draft))
  const production = useCell((s) => s.teachTab === 'line')
  if (!open || production) return null
  const goals = moves.map((_, i) => itemsAfter(items, moves, i + 1).find((o) => o.id === moves[i].part))
  return (
    <>
      {goals.map((g, i) => g && <Frame key={i} item={g} filled />)}
      {draft && <Frame item={draft} />}
    </>
  )
}

export const LOCKED = 'The task is playing. Press Reset to change the cell.'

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
        if (e.button !== 0 || flat() || isPlaying()) return
        // The handle on the tool shows through everything, so it also comes first.
        if (e.intersections.some((i) => i.object.layers.isEnabled(GUIDE_LAYER))) return
        if (useCell.getState().picking) return
        if (e.pointerType === 'touch' && useCell.getState().selected !== id) return
        e.stopPropagation()
        startDrag(id, e.nativeEvent, e.point.y)
      }}
      onClick={(e) => {
        if (flat() || e.delta > 6) return
        e.stopPropagation()
        const { picking, pick, set, say } = useCell.getState()
        if (isPlaying()) return say(LOCKED)
        if (picking) pick(id, [e.point.x, -e.point.z])
        else set({ selected: id })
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

const walkingNow = () => shownFrame()?.walker?.moment

const Solid = memo(function Solid({ item, bad }: { item: Item; bad: boolean }) {
  const ref = useRef<Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const Shape = shapes[item.kind]
  // After every render, because a new size brings new meshes.
  useLayoutEffect(() => {
    if (ref.current) tint(ref.current, bad)
    invalidate()
  })
  useEffect(() => {
    const group = ref.current
    if (!group) return
    groups.set(item.id, group)
    return () => void groups.delete(item.id)
  }, [item.id])
  return (
    <group ref={ref} position={[item.x, item.z, -item.y]} rotation={[0, toRad(item.turn), 0]}>
      <Grab id={item.id}>
        {isHumanoid(item.kind) ? <Humanoid id={item.kind} size={item.size} pose={walkingNow} /> : <Shape size={item.size} make={item.make} />}
      </Grab>
    </group>
  )
})

/** A label over every part that cannot be picked by whoever has to, with the reason. */
function Marks() {
  const doer = useCell((s) => s.doer)
  const moves = useCell((s) => s.job.moves)
  const robot = useStudio((s) => s.robotId)
  const gripper = useStudio((s) => s.gripper)
  const hand = useStudio((s) => s.hand)
  const items = useCell((s) => s.items)
  const flat = useCell((s) => s.view === '2d')
  const main = useCell((s) => (s.fitOpen ? s.task?.part : s.selected))
  if (flat) return null
  const marked = items.flatMap((item) => {
    const text = markOf(item, items, moves, doer, robot, gripper, hand)
    return text ? [{ item, text }] : []
  })
  return marked.map(({ item, text }) => (
    <Html key={item.id} position={[item.x, item.z + item.size[2] + 0.05, -item.y]} center zIndexRange={[1, 0]} pointerEvents="none">
      <span className="mark" data-short={item.id !== main && marked.length > 4} data-main={item.id === main}>
        <span>{text}</span>
      </span>
    </Html>
  ))
}

/** Shows where the part goes while "Which robot fits?" is open. */
function Ghost() {
  const open = useCell((s) => s.fitOpen)
  const task = useCell((s) => s.task)
  const items = useCell((s) => s.items)
  const [part, to] = [task?.part, task?.to].map((id) => items.find((i) => i.id === id))
  if (!open || !task || !part) return null
  const at = to && placedPart(part, to, task.x, task.y)
  return (
    <>
      <Frame item={part} />
      {at && <Frame item={at} filled />}
      {at && (
        <Line
          layers={GUIDE_LAYER}
          points={arc([part.x, part.z + part.size[2], -part.y], [at.x, at.z + at.size[2], -at.y])}
          lineWidth={2}
          dashed
          dashSize={0.035}
          gapSize={0.025}
          depthTest={false}
          {...LINE}
        />
      )}
    </>
  )
}

type P3 = [number, number, number]
function arc(a: P3, b: P3): P3[] {
  const lift = 0.12 + 0.2 * Math.hypot(b[0] - a[0], b[2] - a[2])
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 4 * lift * t * (1 - t), a[2] + (b[2] - a[2]) * t]
  })
}

/** The edges of a part, and its body as a tint when it is not really there. */
function Frame({ item, filled = false }: { item: Item; filled?: boolean }) {
  const [w, d, h] = item.size
  const [x, y] = [w / 2 + 0.003, d / 2 + 0.003]
  const ring = (at: number): P3[] => [[-x, at, -y], [x, at, -y], [x, at, y], [-x, at, y], [-x, at, -y]]
  const posts = [[-x, -y], [x, -y], [x, y], [-x, y]].flatMap(([a, b]): P3[] => [[a, 0.002, b], [a, h + 0.003, b]])
  return (
    <group position={[item.x, item.z, -item.y]} rotation={[0, toRad(item.turn), 0]}>
      <Line layers={GUIDE_LAYER} points={ring(h + 0.003)} lineWidth={1.8} {...LINE} />
      <Line layers={GUIDE_LAYER} points={ring(0.002)} lineWidth={1.8} {...LINE} />
      <Line layers={GUIDE_LAYER} segments points={posts} lineWidth={1.8} {...LINE} />
      {filled && (
        <mesh layers={GUIDE_LAYER} position={[0, h / 2, 0]}>
          <boxGeometry args={[w, h, d]} />
          <meshBasicMaterial color={colors.accent} transparent opacity={0.28} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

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
