/** Draws a cell that is only shown: behind the start screen, and twice for the comparison. Nothing here can be clicked. */
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { Group } from 'three'
import type { Kit } from '../cell/acts.ts'
import { STAND_HEIGHT } from '../cell/check.ts'
import type { Cell } from '../cell/file.ts'
import { isHumanoid } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { lineBase } from '../cell/line.ts'
import type { LineFrame } from '../cell/lineFrame.ts'
import type { Frame } from '../cell/planner.ts'
import { toRad } from '../kinematics/math.ts'
import { gripper, gripperAngles, models } from '../robots/models.ts'
import { Humanoid, shapes } from './ItemShapes.tsx'
import { LineParts } from './LineScene.tsx'
import { Stand } from './Stand.tsx'
import { createRig } from './rig.ts'
import { useModel } from './useModel.ts'

interface Props {
  cell: Pick<Cell, 'robot' | 'items' | 'line'>
  /** The moment to show, or null for the cell as it was built. */
  frame: () => Frame | LineFrame | null
  time: () => number
  kit?: Kit | null
}

export function CellView({ cell, frame, time, kit = null }: Props) {
  const { robot, line } = cell
  const place = useMemo(() => ({ x: robot.x, y: robot.y, turn: robot.turn }), [robot])
  const items = useMemo(() => (line ? lineBase(line, cell.items, place) : cell.items), [line, cell.items, place])
  const groups = useRef(new Map<string, Group>())
  const now = () => frame() as LineFrame | null
  useFrame(() => {
    const f = frame()
    const at = new Map((f?.items ?? items).map((i) => [i.id, i]))
    for (const [id, group] of groups.current) {
      const item = at.get(id)
      group.visible = item !== undefined
      if (!item) continue
      const held = f?.held?.id === id ? f.held : carriedIn(f)?.id === id ? carriedIn(f) : null
      if (f && 'walker' in f && f.walker?.id === id) {
        // Its body is placed in the cell, not on the spot where it began.
        group.position.set(0, 0, 0)
        group.rotation.set(0, 0, 0)
      } else if (held) {
        const { pos, quat } = held
        group.position.set(pos[0], pos[2], -pos[1])
        group.quaternion.set(quat[0], quat[2], -quat[1], quat[3])
      } else {
        group.position.set(item.x, item.z, -item.y)
        group.rotation.set(0, toRad(item.turn), 0)
      }
    }
  }, -1)
  return (
    <>
      {items.map((item) => (
        <Thing key={item.id} item={item} groups={groups.current} frame={frame} />
      ))}
      {line && <LineParts line={line} base={items} place={place} kit={kit} source={{ now, time }} />}
      <group position={[place.x, 0, -place.y]} rotation={[0, toRad(place.turn), 0]}>
        <Stand bad={false} />
        <group position={[0, STAND_HEIGHT, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <Arm robot={robot} frame={frame} />
        </group>
      </group>
    </>
  )
}

const carriedIn = (f: Frame | LineFrame | null) => (f && 'carried' in f ? f.carried : null)

function Thing({ item, groups, frame }: { item: Item; groups: Map<string, Group>; frame: Props['frame'] }) {
  const Shape = shapes[item.kind]
  return (
    <group
      ref={(g) => {
        if (g) groups.set(item.id, g)
        else groups.delete(item.id)
      }}
      position={[item.x, item.z, -item.y]}
      rotation={[0, toRad(item.turn), 0]}
    >
      {isHumanoid(item.kind) ? (
        <Humanoid
          id={item.kind}
          size={item.size}
          pose={() => {
            const f = frame()
            return f && 'walker' in f ? f.walker?.moment : null
          }}
        />
      ) : (
        <Shape size={item.size} make={item.make} />
      )}
    </group>
  )
}

function Arm({ robot, frame }: { robot: Cell['robot']; frame: Props['frame'] }) {
  const arm = useModel(robot.model)
  const fingers = useModel(robot.gripper ? 'gripper2f85' : null)
  const rig = useMemo(() => arm && createRig(arm, models[robot.model]), [arm, robot.model])
  const hand = useMemo(() => fingers && createRig(fingers, gripper), [fingers])
  useLayoutEffect(() => {
    if (!rig || !hand) return
    const { tool } = models[robot.model]
    const mount = new Group()
    mount.position.set(...tool.pos)
    mount.quaternion.set(...tool.quat)
    mount.add(hand.base)
    rig.link(tool.link).add(mount)
    return () => void mount.removeFromParent()
  }, [rig, hand, robot.model])
  useFrame(() => {
    const f = frame()
    rig?.pose(f?.joints ?? robot.joints)
    hand?.pose(gripperAngles(f?.grip ?? 0))
  }, -2)
  return rig ? <primitive object={rig.base} /> : null
}
