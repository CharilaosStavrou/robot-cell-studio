import { CameraControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { NeutralToneMapping, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { Fog } from 'three'
import { highestPoint } from '../kinematics/fk.ts'
import { armModel, models } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import type { Look } from '../state/store.ts'
import type { Cell } from '../cell/file.ts'
import { eyeOf } from './eye.ts'
import { cameraMemory } from './memory.ts'
import { installViewport } from './drag.ts'
import { motion, reducedMotion } from './motion.ts'
import { toCell } from '../cell/items.ts'
import { bounds, fitPlan, lineFoot, pictureShift, usePlan } from './plan.ts'
import { frozen } from './Showcase.tsx'
import { GUIDE_LAYER } from './theme.ts'

const FOV = 30
/** Seen from high up through a long lens, the scene looks almost like the drawing. */
const TOP_FOV = 7
const FLIGHT = 0.95 // seconds
/** Directions of the ready-made views, from the cell to the camera. Exactly from above, the camera would not know where up is. */
const FROM = { front: [0, 0.28, 1], side: [1, 0.28, 0], top: [0, 1, 0.004] } as const
/** Radians per second while the camera goes round by itself. */
const ORBIT = 0.1
/** The view of the cell behind the start screen, and how far the camera swings to each side of it. */
const SHOWCASE: View = [5.5, 3.9, 8.2, 0.25, 0.62, -0.1]
const SWING = 0.32

/** Camera position and look-at point that show the whole cell. Tall screens need more distance. */
type View = [number, number, number, number, number, number]
function homeView(width: number, height: number, side: Look = 'home'): View {
  if (side !== 'home') return wayView(width, height, highestPoint(models[useStudio.getState().robotId], models[useStudio.getState().robotId].ready), 0.6, FROM[side])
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
function wayView(width: number, height: number, top: number, around: number, dir: readonly [number, number, number] = [2.12, 1.9, 2.72]): View {
  const { items, place, route, teachOpen, teachTab } = useCell.getState()
  const production = teachOpen && teachTab === 'line'
  const b = bounds(items, place, production ? 0.1 : around, route?.points)
  const corners = [b.x0, b.x1].flatMap((x) => [b.y0, b.y1].map((y) => new Vector3(x, 0, -y)))
  for (const i of items) {
    // A machine is so big that its corners matter; for smaller things the middle will do.
    const ends = production ? [-0.5, 0.5].flatMap((u) => [-0.5, 0.5].map((v) => toCell(i, u * i.size[0], v * i.size[1]))) : [[i.x, i.y]]
    for (const [x, y] of ends) corners.push(new Vector3(x, i.z + i.size[2], -y))
  }
  corners.push(new Vector3(place.x, 0.5 + top, -place.y))
  const free = window.innerWidth > 860 ? [212, 84, width - 352, height - (production ? lineFoot() + 12 : teachOpen ? 222 : 150)] : [12, 92, width - 12, height - (production ? lineFoot() + 10 : 168)]
  const [dx, dy] = pictureShift(width, height)
  const eye = new PerspectiveCamera(FOV, width / height, 0.1, 100)
  const look = new Vector3((b.x0 + b.x1) / 2, 0.3, -(b.y0 + b.y1) / 2)
  const from = new Vector3(...dir).normalize()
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
    cameraMemory.picture = (w, h) => {
      const size = gl.domElement
      const cut = Math.min(size.width / w, size.height / h)
      // From the side the user looks from, and so that the whole cell fits the part that is cut out.
      const c = controls.current
      const { items, place, route, view: now } = useCell.getState()
      const look = c && now === '3d' ? c.getPosition(new Vector3()).sub(c.getTarget(new Vector3())).normalize() : undefined
      const lens = (Math.atan(Math.tan((FOV * Math.PI) / 360) * ((h * cut) / size.height)) * 360) / Math.PI
      const { from, to } = eyeOf({ items, route, robot: { ...place } as Cell['robot'] }, w / h, look, lens)
      const eye = new PerspectiveCamera(FOV, size.width / size.height, 0.05, 80)
      eye.position.copy(from)
      eye.lookAt(to)
      eye.updateMatrixWorld()
      // Drawn directly, so the tone has to be set here even where an effect does it otherwise.
      const tone = gl.toneMapping
      gl.toneMapping = NeutralToneMapping
      const fog = scene.fog as Fog | null
      const haze = fog && [fog.near, fog.far]
      if (fog) {
        fog.near = from.distanceTo(to) * 1.15 + 1
        fog.far = from.distanceTo(to) * 1.3 + 9
      }
      gl.render(scene, eye)
      if (fog && haze) [fog.near, fog.far] = haze
      const out = Object.assign(document.createElement('canvas'), { width: w, height: h })
      out.getContext('2d')?.drawImage(size, (size.width - w * cut) / 2, (size.height - h * cut) / 2, w * cut, h * cut, 0, 0, w, h)
      gl.toneMapping = tone
      invalidate()
      return out
    }
    return () => {
      cameraMemory.keep = null
      cameraMemory.picture = null
    }
  }, [invalidate, gl, scene])

  const orbit = useStudio((s) => s.orbit)
  const swung = useRef(0)
  const showcase = useStudio((s) => s.showcase)
  // Shifts the picture so the robot sits in the space the panels leave free.
  useEffect(() => {
    const [x, y] = orbit ? [0, 0] : showcase ? [-width * 0.17, height * 0.17] : pictureShift(width, height)
    ;(camera as PerspectiveCamera).setViewOffset(width, height, x, y, width, height)
    invalidate()
  }, [camera, width, height, orbit, showcase, invalidate])

  // The start screen borrows the camera and gives it back.
  useEffect(() => {
    const c = controls.current
    if (!showcase || !c) return
    const back = cameraMemory.keep?.()
    void c.setLookAt(...SHOWCASE, false)
    const { viewReset } = useStudio.getState()
    // An opened example has a view of its own, and the camera flies there from here.
    return () => {
      if (useStudio.getState().viewReset === viewReset) back?.()
    }
  }, [showcase])

  useEffect(() => {
    const { robotId, gripper, hand } = useStudio.getState()
    const { items, place, route, picking, view: now } = useCell.getState()
    // While a path is drawn, there has to be free floor around the cell.
    const room = armModel(robotId, gripper, hand).reach.radius + (picking === 'path' ? 0.6 : 0)
    if (now === '2d') fitPlan(width, height, items, place, room, route?.points ?? [])
    const c = controls.current
    if (!c || !started) return
    const side = useStudio.getState().look
    const [x, y, z, ...look] = homeView(width, height, side)
    // A view the user has chosen stays when another robot comes.
    home.current = side === 'home' ? new Vector3(x, y, z) : null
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
      const { robotId, gripper, hand } = useStudio.getState()
      const { items, place, route } = useCell.getState()
      fitPlan(width, height, items, place, armModel(robotId, gripper, hand).reach.radius, route?.points ?? [])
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
    if ((orbit || (showcase && !frozen.now)) && controls.current && !reducedMotion()) {
      const c = controls.current
      swung.current += Math.min(dt, 0.1)
      // Round and round for a recording; behind the start screen never so far that the machine hides the arm.
      if (orbit) c.azimuthAngle += ORBIT * Math.min(dt, 0.1)
      else void c.rotateTo(Math.atan2(SHOWCASE[0] - SHOWCASE[3], SHOWCASE[2] - SHOWCASE[5]) + SWING * Math.sin(swung.current * 0.16), c.polarAngle, false)
      motion.active = true
      invalidate()
    }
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
      enabled={!busy && !moving && view === '3d' && !showcase}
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
