import { CameraControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { Fog } from 'three'
import { highestPoint } from '../kinematics/fk.ts'
import { armModel, models } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { installViewport } from './drag.ts'
import { motion, reducedMotion } from './motion.ts'
import { toCell } from '../cell/items.ts'
import { bounds, fitPlan, lineFoot, pictureShift, usePlan } from './plan.ts'
import { GUIDE_LAYER } from './theme.ts'

const FOV = 30
/** Seen from high up through a long lens, the scene looks almost like the drawing. */
const TOP_FOV = 7
const FLIGHT = 0.95 // seconds

/** Camera position and look-at point that show the whole cell. Tall screens need more distance. */
function homeView(width: number, height: number): [number, number, number, number, number, number] {
  const aspect = width / height
  const { items, place, teachOpen, teachTab, route, picking, line } = useCell.getState()
  const b = bounds(items, place)
  const size = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2
  const { robotId } = useStudio.getState()
  const top = highestPoint(models[robotId], models[robotId].ready)
  const grow = Math.max(1, size / 1.25, 1 + (top - 0.72) * 0.7)
  const k = (aspect < 0.9 ? 1.45 : aspect < 1.4 ? 1.15 : 1) * grow * (teachOpen ? 1.16 : 1)
  const middle = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]
  const t = Math.min(1, Math.max(0, size / 1.25 - 1) * 2) // slide from the robot to the middle of a larger cell
  const look = [place.x + 0.2 + (middle[0] - place.x - 0.2) * t, 0.62 - 0.12 * t + Math.max(0, top - 0.72) * 0.35 - (teachOpen ? 0.16 * k : 0), // the timeline covers the lower edge
    -(place.y + (middle[1] - place.y) * t)]
  const from = [2.12 * k, (0.8 + 0.75 * t) * k, 2.72 * k]
  const drawing = picking === 'path'
  if (teachOpen && (drawing || route?.points.length || (teachTab === 'line' && line))) return wayView(width, height, top, drawing ? 1.3 : 0.35)
  return [look[0] + from[0], look[1] + from[1], look[2] + from[2], look[0], look[1], look[2]]
}

/** Fits the cell and the path of the mobile robot between the panels and the timeline. */
function wayView(width: number, height: number, top: number, around: number): [number, number, number, number, number, number] {
  const { items, place, route, teachTab } = useCell.getState()
  const production = teachTab === 'line'
  const b = bounds(items, place, production ? 0.1 : around, route?.points)
  const corners = [b.x0, b.x1].flatMap((x) => [b.y0, b.y1].map((y) => new Vector3(x, 0, -y)))
  for (const i of items) {
    // A machine is so big that its corners matter; for smaller things the middle will do.
    const ends = production ? [-0.5, 0.5].flatMap((u) => [-0.5, 0.5].map((v) => toCell(i, u * i.size[0], v * i.size[1]))) : [[i.x, i.y]]
    for (const [x, y] of ends) corners.push(new Vector3(x, i.z + i.size[2], -y))
  }
  corners.push(new Vector3(place.x, 0.5 + top, -place.y))
  const free = window.innerWidth > 860 ? [212, 84, width - 352, height - (production ? lineFoot() + 12 : 222)] : [12, 92, width - 12, height - (production ? lineFoot() + 10 : 168)]
  const [dx, dy] = pictureShift(width, height)
  const eye = new PerspectiveCamera(FOV, width / height, 0.1, 100)
  const look = new Vector3((b.x0 + b.x1) / 2, 0.3, -(b.y0 + b.y1) / 2)
  const from = new Vector3(2.12, 1.9, 2.72).normalize()
  let far = 8
  for (let n = 0; n < 12; n++) {
    eye.position.copy(look).addScaledVector(from, far)
    eye.lookAt(look)
    eye.updateMatrixWorld()
    const seen = corners.map((c) => c.clone().project(eye)).map((c) => [((c.x + 1) / 2) * width - dx, ((1 - c.y) / 2) * height - dy])
    const [x0, y0, x1, y1] = [Math.min(...seen.map((c) => c[0])), Math.min(...seen.map((c) => c[1])), Math.max(...seen.map((c) => c[0])), Math.max(...seen.map((c) => c[1]))]
    const metre = (2 * far * Math.tan((FOV * Math.PI) / 360)) / height
    look.add(new Vector3(1, 0, 0).applyQuaternion(eye.quaternion).multiplyScalar(((x0 + x1 - free[0] - free[2]) / 2) * metre))
    look.add(new Vector3(0, 1, 0).applyQuaternion(eye.quaternion).multiplyScalar(((free[1] + free[3] - y0 - y1) / 2) * metre))
    far = Math.min(40, Math.max(4, far * Math.max((x1 - x0) / (free[2] - free[0]), (y1 - y0) / (free[3] - free[1]))))
  }
  return [...look.clone().addScaledVector(from, far).toArray(), ...look.toArray()]
}

interface Shot {
  target: Vector3
  /** Angle from straight above, angle around the vertical, and half the height in view. */
  tip: number
  around: number
  frame: number
}
const target = new Vector3()

/** Remembers where the camera is, and returns a function that puts it back there. Null before there is one. */
export const cameraMemory: { keep: (() => () => void) | null } = { keep: null }

export function CameraRig() {
  const controls = useRef<CameraControls>(null)
  const { camera, gl, raycaster, scene, invalidate } = useThree()
  const { width, height } = useThree((s) => s.size)
  const reset = useStudio((s) => s.viewReset)
  const started = useStudio((s) => s.started)
  const robotId = useStudio((s) => s.robotId)
  /** Where the last home view was, to know whether the user has moved the camera since. */
  const home = useRef<Vector3 | null>(null)
  const busy = useStudio((s) => s.dragging)
  const moving = useCell((s) => s.moving !== null)
  const view = useCell((s) => s.view)
  /** 0 is the 3D view, 1 is straight above. */
  const flight = useRef({ t: 0, from: null as Shot | null, rolling: false })

  useEffect(() => {
    camera.layers.enable(GUIDE_LAYER)
    raycaster.layers.enable(GUIDE_LAYER)
  }, [camera, raycaster])

  useEffect(() => {
    cameraMemory.keep = () => {
      const c = controls.current
      const [eye, look] = [new Vector3(), new Vector3()]
      c?.getPosition(eye)
      c?.getTarget(look)
      const { from } = flight.current
      const plan = usePlan.getState()
      const last = home.current?.clone() ?? null
      return () => {
        void controls.current?.setLookAt(...eye.toArray(), ...look.toArray(), false)
        home.current = last
        if (from) flight.current.from = from
        usePlan.setState({ x: plan.x, y: plan.y, scale: plan.scale })
        invalidate()
      }
    }
    return () => void (cameraMemory.keep = null)
  }, [invalidate])

  // Shifts the picture so the robot sits in the space the panels leave free.
  useEffect(() => {
    ;(camera as PerspectiveCamera).setViewOffset(width, height, ...pictureShift(width, height), width, height)
    invalidate()
  }, [camera, width, height, invalidate])

  useEffect(() => {
    const { robotId, gripper } = useStudio.getState()
    const { items, place, route, picking, view: now } = useCell.getState()
    // While a path is drawn, there has to be free floor around the cell.
    const room = armModel(robotId, gripper).reach.radius + (picking === 'path' ? 0.6 : 0)
    if (now === '2d') fitPlan(width, height, items, place, room, route?.points ?? [])
    const c = controls.current
    if (!c || !started) return
    const [x, y, z, ...look] = homeView(width, height)
    home.current = new Vector3(x, y, z)
    if (now === '2d') {
      // Coming back from the plan should show the whole cell as well.
      void c.setLookAt(x, y, z, ...look, false)
      if (flight.current.from) flight.current.from = shotOf(new Vector3(x, y, z), new Vector3(...look))
      return
    }
    if (reset === 0 && !reducedMotion()) void c.setLookAt(x * 1.25 + 0.9, y + 0.5, z * 1.15, ...look, false)
    void c.setLookAt(x, y, z, ...look, !reducedMotion())
    invalidate()
    // Only a reset or the first robot moves the camera; resizing must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reset, started])

  // A taller robot gets more room, unless the user has chosen a view of their own.
  useEffect(() => {
    const c = controls.current
    if (!c || !home.current || view !== '3d' || c.getPosition(new Vector3()).distanceTo(home.current) > 0.03) return
    const [x, y, z, ...look] = homeView(width, height)
    home.current.set(x, y, z)
    void c.setLookAt(x, y, z, ...look, !reducedMotion())
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [robotId])

  // How dragging finds the floor while the 3D view is on.
  useEffect(() => {
    if (view !== '3d') return
    const ray = new Raycaster()
    const at = new Vector2()
    const plane = new Plane(new Vector3(0, 1, 0))
    const hit = new Vector3()
    return installViewport({
      toPlane(clientX, clientY, z) {
        const r = gl.domElement.getBoundingClientRect()
        at.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2)
        ray.setFromCamera(at, camera)
        plane.constant = -z
        const p = ray.ray.intersectPlane(plane, hit)
        // Near the horizon a pixel is many metres.
        return p && p.distanceTo(camera.position) < 40 ? [p.x, -p.z] : null
      },
      pull: () => 0.045,
    })
  }, [view, camera, gl])

  useEffect(() => {
    if (view === '2d') {
      const c = controls.current
      if (!c) return
      flight.current.from ??= shotOf(camera.position.clone(), c.getTarget(new Vector3()))
      const { robotId, gripper } = useStudio.getState()
      const { items, place, route } = useCell.getState()
      fitPlan(width, height, items, place, armModel(robotId, gripper).reach.radius, route?.points ?? [])
    } else usePlan.setState({ shown: false })
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, invalidate])

  // The scene stands still behind the plan, so it needs a push when the plan goes away.
  const shown = usePlan((s) => s.shown)
  useEffect(() => {
    if (!shown) invalidate()
  }, [shown, invalidate])

  useFrame((_, dt) => {
    const cam = camera as PerspectiveCamera
    if (controls.current?.active) motion.active = true
    const f = flight.current
    const goal = view === '2d' ? 1 : 0
    if (f.from && f.t !== goal) {
      // The first frame after a pause reports the pause; later ones tell how slow drawing is.
      const step = reducedMotion() ? 1 : Math.min(dt, f.rolling ? 0.2 : 1 / 60) / FLIGHT
      f.rolling = true
      f.t = goal ? Math.min(1, f.t + step) : Math.max(0, f.t - step)
      fly(cam, f.from, f.t, height)
      motion.active = true
      if (f.t === goal) f.rolling = false
      if (f.t === 1) usePlan.setState({ shown: true })
      if (f.t === 0) {
        f.from = null
        cam.far = 60
        cam.updateProjectionMatrix()
      }
      invalidate()
    }
    // The haze starts behind the cell, however far away the camera is.
    const fog = scene.fog as Fog | null
    if (fog) {
      const away = cam.position.distanceTo(controls.current?.getTarget(target) ?? target)
      fog.near = away * 1.15 + 1
      fog.far = away * 1.3 + 9
    }
  })

  return (
    <CameraControls
      ref={controls}
      enabled={!busy && !moving && view === '3d'}
      minDistance={0.9}
      maxDistance={18}
      maxPolarAngle={Math.PI * 0.493}
      smoothTime={0.28}
      draggingSmoothTime={0.09}
      dollySpeed={0.6}
      truckSpeed={1.2}
    />
  )
}

function shotOf(position: Vector3, look: Vector3): Shot {
  const arm = position.clone().sub(look)
  const r = arm.length()
  return {
    target: look,
    tip: Math.acos(Math.min(1, arm.y / r)),
    around: Math.atan2(arm.x, arm.z),
    frame: r * Math.tan((FOV * Math.PI) / 360),
  }
}

/** Swings from the 3D view to the spot above the plan while the lens gets longer. */
function fly(cam: PerspectiveCamera, from: Shot, t: number, height: number) {
  const e = t * t * (3 - 2 * t)
  const plan = usePlan.getState()
  const frame = Math.exp(Math.log(from.frame) * (1 - e) + Math.log(height / 2 / plan.scale) * e)
  const fov = FOV + (TOP_FOV - FOV) * e
  const r = frame / Math.tan((fov * Math.PI) / 360)
  const [tip, around] = [from.tip * (1 - e), from.around * (1 - e)]
  target.set(plan.x, 0, -plan.y).lerp(from.target, 1 - e)
  cam.position.set(
    target.x + r * Math.sin(tip) * Math.sin(around),
    target.y + r * Math.cos(tip),
    target.z + r * Math.sin(tip) * Math.cos(around),
  )
  cam.rotation.set(tip - Math.PI / 2, around, 0, 'YXZ')
  cam.fov = fov
  cam.far = Math.max(60, r + 20)
  cam.near = Math.max(0.05, r / 200)
  if (t === 0) cam.near = 0.05
  cam.updateProjectionMatrix()
}
