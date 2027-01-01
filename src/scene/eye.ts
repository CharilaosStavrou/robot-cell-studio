import { PerspectiveCamera, Vector3 } from 'three'
import type { Cell } from '../cell/file.ts'
import { toCell } from '../cell/items.ts'
import { bounds } from './plan.ts'

type Eye = { from: Vector3; to: Vector3 }
const LOOK = new Vector3(2.12, 1.75, 2.72).normalize()
/** Where the camera has to be to have the whole cell in the picture, from the usual side or another one. */
export function eyeOf({ items, robot, route }: Pick<Cell, 'items' | 'robot' | 'route'>, aspect: number, look = LOOK, fov = 30, tight = false): Eye {
  const b = bounds(items, robot, 0.3, route?.points)
  const corners = items.flatMap((i) => [-0.5, 0.5].flatMap((u) => [-0.5, 0.5].map((v) => toCell(i, u * i.size[0], v * i.size[1]))).map(([x, y]) => new Vector3(x, i.z + i.size[2], -y)))
  // Without the corners of the floor that are empty, what stands there fills more of a wide picture.
  corners.push(new Vector3(robot.x, 1.5, -robot.y), ...(tight ? [] : [b.x0, b.x1].flatMap((x) => [b.y0, b.y1].map((y) => new Vector3(x, 0, -y)))))
  const to = new Vector3((b.x0 + b.x1) / 2, 0.5, -(b.y0 + b.y1) / 2)
  const cam = new PerspectiveCamera(fov, aspect, 0.1, 100)
  let far = 8
  for (let n = 0; n < 10; n++) {
    cam.position.copy(to).addScaledVector(look, far)
    cam.lookAt(to)
    cam.updateMatrixWorld()
    const seen = corners.map((c) => c.clone().project(cam))
    const [x0, x1] = [Math.min(...seen.map((c) => c.x)), Math.max(...seen.map((c) => c.x))]
    const [y0, y1] = [Math.min(...seen.map((c) => c.y)), Math.max(...seen.map((c) => c.y))]
    const tall = far * Math.tan((fov * Math.PI) / 360)
    to.add(new Vector3(1, 0, 0).applyQuaternion(cam.quaternion).multiplyScalar(((x0 + x1) / 2) * tall * aspect))
    to.add(new Vector3(0, 1, 0).applyQuaternion(cam.quaternion).multiplyScalar(((y0 + y1) / 2) * tall))
    far = Math.min(60, Math.max(3, (far * Math.max(x1 - x0, y1 - y0)) / (tight ? 1.6 : 1.8)))
  }
  return { from: to.clone().addScaledVector(look, far), to }
}
