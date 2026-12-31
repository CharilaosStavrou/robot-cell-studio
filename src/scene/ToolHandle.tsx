import { useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Color, Plane, Quaternion, Raycaster, Vector2, Vector3 } from 'three'
import type { Group, PerspectiveCamera } from 'three'
import { toolPose } from '../kinematics/fk.ts'
import { quatFromAxisAngle, quatMul } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import { armModel } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { baseToWorld, dirToWorld, worldToBase } from './frames.ts'
import { motion } from './motion.ts'
import { GUIDE_LAYER, colors } from './theme.ts'

type Part = 'ball' | 0 | 1 | 2
const AXES: { dir: Vec3; color: string; turn: [number, number, number] }[] = [
  { dir: [1, 0, 0], color: colors.x, turn: [0, 0, -Math.PI / 2] },
  { dir: [0, 1, 0], color: colors.y, turn: [0, 0, 0] },
  { dir: [0, 0, 1], color: colors.z, turn: [Math.PI / 2, 0, 0] },
]

/**
 * The handle on the tool. The ball moves freely in the plane of the screen, the arrows
 * move along one axis and the rings turn the tool about one axis.
 */
export function ToolHandle() {
  const { camera, gl, invalidate } = useThree()
  const gizmo = useStudio((s) => s.gizmo)
  const bad = useStudio((s) => s.status === 'out-of-reach' || s.status === 'angle-locked' || s.change?.phase === 'blocked')
  const root = useRef<Group>(null)
  const [hover, setHover] = useState<Part | null>(null)
  const [grabbed, setGrabbed] = useState<Part | null>(null)
  const request = useRef<{ pos: Vec3; quat?: Quat } | null>(null)
  const active = grabbed ?? hover

  useEffect(() => {
    gl.domElement.style.cursor = grabbed !== null ? 'grabbing' : hover !== null ? 'grab' : ''
    invalidate()
  }, [grabbed, hover, gl, invalidate])

  useFrame(() => {
    const s = useStudio.getState()
    if (request.current) {
      s.moveTool(request.current.pos, request.current.quat)
      request.current = null
    }
    if (!root.current || motion.q.length === 0) return
    const now = useStudio.getState()
    // While held, or when the target is out of reach, the handle shows the request.
    // Otherwise it rides on the arm.
    const onTarget = now.dragging || now.change !== null || now.status === 'out-of-reach' || now.status === 'angle-locked'
    const pos = onTarget ? now.target.pos : toolPose(armModel(now.robotId, now.gripper, now.hand), motion.q).pos
    root.current.position.set(...pos)
    const cam = camera as PerspectiveCamera
    const distance = cam.position.distanceTo(baseToWorld(pos, useCell.getState().place))
    root.current.scale.setScalar(distance * Math.tan((cam.fov * Math.PI) / 360))
  }, -1)

  const grab = useCallback(
    (part: Part) => (e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0 || useCell.getState().view === '2d') return
      e.stopPropagation()
      const store = useStudio.getState()
      const { pos, quat } = store.target
      const { place } = useCell.getState()
      const origin = baseToWorld(pos, place)
      const turning = store.gizmo === 'rotate' && part !== 'ball'
      const axis = part === 'ball' ? null : dirToWorld(AXES[part].dir, place)
      const view = camera.getWorldDirection(new Vector3())
      // The plane the pointer moves in: the screen, the ring, or the one that holds the arrow.
      const normal =
        axis === null ? view : turning ? axis : view.clone().addScaledVector(axis, -view.dot(axis)).normalize()
      const plane = new Plane().setFromNormalAndCoplanarPoint(normal, origin)
      const ray = new Raycaster()
      const pointer = new Vector2()
      const hit = (event: PointerEvent) => {
        const r = gl.domElement.getBoundingClientRect()
        pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, 1 - ((event.clientY - r.top) / r.height) * 2)
        ray.setFromCamera(pointer, camera)
        return ray.ray.intersectPlane(plane, new Vector3())
      }
      const first = hit(e.nativeEvent)
      if (!first) return
      const id = e.pointerId
      const from = first.clone().sub(origin)

      const move = (event: PointerEvent) => {
        if (event.pointerId !== id) return
        const p = hit(event)
        if (!p) return
        if (turning && axis) {
          const to = p.sub(origin)
          const angle = Math.atan2(from.clone().cross(to).dot(axis), from.dot(to))
          request.current = { pos, quat: quatMul(quatFromAxisAngle(AXES[part as 0].dir, angle), quat) }
        } else {
          const delta = p.sub(first)
          if (axis) delta.copy(axis.clone().multiplyScalar(delta.dot(axis)))
          request.current = { pos: worldToBase(origin.clone().add(delta), place) }
        }
        motion.active = true
        invalidate()
      }
      const end = (event: PointerEvent) => {
        if (event.pointerId !== id) return
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        setGrabbed(null)
        useStudio.getState().set({ dragging: false, hint: false })
        invalidate()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
      setGrabbed(part)
      store.set({ dragging: true })
    },
    [camera, gl, invalidate],
  )

  const events = (part: Part) => ({
    onPointerDown: grab(part),
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      setHover(part)
    },
    onPointerOut: () => setHover(null),
  })
  const flat = (color: string, on: boolean, opacity = 1) => (
    <meshBasicMaterial
      color={on ? new Color(color).lerp(new Color('#ffffff'), 0.25) : color}
      transparent
      opacity={opacity}
      depthTest={false}
      depthWrite={false}
      toneMapped={false}
    />
  )
  const hidden = <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
  const ringTurn = useMemo(
    () => AXES.map((a) => new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...a.dir))),
    [],
  )

  // Sizes are fractions of half the screen height, so the handle looks the same at any zoom.
  return (
    <group ref={root}>
      <group>
        <mesh layers={GUIDE_LAYER} renderOrder={24}>
          <sphereGeometry args={[active === 'ball' ? 0.034 : 0.03, 32, 20]} />
          {flat('#ffffff', false)}
        </mesh>
        <mesh layers={GUIDE_LAYER} renderOrder={25}>
          <sphereGeometry args={[active === 'ball' ? 0.026 : 0.022, 32, 20]} />
          {flat(bad ? colors.bad : colors.accent, false)}
        </mesh>
        <mesh layers={GUIDE_LAYER} {...events('ball')}>
          <sphereGeometry args={[0.055, 16, 12]} />
          {hidden}
        </mesh>
      </group>
      {gizmo === 'move'
        ? AXES.map((a, i) => {
            const on = active === i
            return (
              <group key={`move${i}`} rotation={a.turn}>
                <mesh layers={GUIDE_LAYER} position={[0, 0.115, 0]} renderOrder={20}>
                  <cylinderGeometry args={[0.0042, 0.0042, 0.15, 12]} />
                  {flat(a.color, on, 0.95)}
                </mesh>
                <mesh layers={GUIDE_LAYER} position={[0, 0.21, 0]} renderOrder={21}>
                  <coneGeometry args={[on ? 0.019 : 0.016, 0.046, 24]} />
                  {flat(a.color, on, 0.95)}
                </mesh>
                <mesh layers={GUIDE_LAYER} position={[0, 0.16, 0]} {...events(i as Part)}>
                  <cylinderGeometry args={[0.032, 0.032, 0.17, 8]} />
                  {hidden}
                </mesh>
              </group>
            )
          })
        : AXES.map((a, i) => (
            <group key={`turn${i}`} quaternion={ringTurn[i]}>
              <mesh layers={GUIDE_LAYER} renderOrder={20}>
                <torusGeometry args={[0.2 + i * 0.012, active === i ? 0.0062 : 0.0042, 10, 96]} />
                {flat(a.color, active === i, 0.95)}
              </mesh>
              <mesh layers={GUIDE_LAYER} {...events(i as Part)}>
                <torusGeometry args={[0.2 + i * 0.012, 0.02, 8, 48]} />
                {hidden}
              </mesh>
            </group>
          ))}
      <TargetLine scaleOf={root} />
    </group>
  )
}

const line = { from: new Vector3(), to: new Vector3() }

/** Joins the tool and a target it cannot reach, or not yet. */
function TargetLine({ scaleOf }: { scaleOf: RefObject<Group | null> }) {
  const ref = useRef<Group>(null)
  const far = useStudio((s) => s.status === 'out-of-reach' || s.change?.phase === 'blocked')
  const waits = useStudio((s) => s.change !== null)
  useFrame(() => {
    if (!ref.current || !scaleOf.current || motion.q.length === 0) return
    const s = useStudio.getState()
    line.from.set(...s.target.pos)
    line.to.set(...toolPose(armModel(s.robotId, s.gripper, s.hand), motion.q).pos).sub(line.from)
    const length = line.to.length() / scaleOf.current.scale.x
    ref.current.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), line.to.normalize())
    const dots = ref.current.children
    dots.forEach((d, i) => {
      const y = 0.055 + i * 0.03
      d.position.y = y
      d.visible = y < length
    })
  })
  if (!far && !waits) return null
  return (
    <group ref={ref}>
      {Array.from({ length: 60 }, (_, i) => (
        <mesh key={i} layers={GUIDE_LAYER} renderOrder={19}>
          <sphereGeometry args={[0.0045, 8, 6]} />
          <meshBasicMaterial color={far ? colors.bad : colors.accent} transparent depthTest={false} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}
