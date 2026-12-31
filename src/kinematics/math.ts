/** Small, allocation-light vector and quaternion helpers. Quaternions are [x, y, z, w]. */
export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]

export const quatMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]

export const quatConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

export const quatNormalize = (q: Quat): Quat => {
  const n = Math.hypot(q[0], q[1], q[2], q[3])
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}

export const quatFromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}

/** From three axes that stand at right angles: the columns of the rotation matrix. */
export const quatFromMatrix = (x: Vec3, y: Vec3, z: Vec3): Quat => {
  const trace = x[0] + y[1] + z[2]
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1)
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2])
    return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2])
    return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1])
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]
}

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const [x, y, z, w] = q
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ]
}

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const norm = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export const distance = (a: Vec3, b: Vec3): number => norm(sub(a, b))

/** Rotation vector (axis times angle) that turns `from` into `to`, in the parent frame. */
export const rotationError = (from: Quat, to: Quat): Vec3 => {
  let d = quatMul(to, quatConj(from))
  if (d[3] < 0) d = [-d[0], -d[1], -d[2], -d[3]]
  const s = Math.hypot(d[0], d[1], d[2])
  if (s < 1e-12) return [2 * d[0], 2 * d[1], 2 * d[2]]
  const k = (2 * Math.atan2(s, d[3])) / s
  return [d[0] * k, d[1] * k, d[2] * k]
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
export const toDeg = (r: number) => (r * 180) / Math.PI
export const toRad = (d: number) => (d * Math.PI) / 180

/** Smallest turn that makes the tool axis (local Z) point at the floor. */
export const aimDown = (q: Quat): Quat => {
  const z = rotate(q, [0, 0, 1])
  const axis = cross(z, [0, 0, -1])
  const s = norm(axis)
  if (s < 1e-9) return z[2] < 0 ? q : quatMul([1, 0, 0, 0], q)
  const turn = quatFromAxisAngle([axis[0] / s, axis[1] / s, axis[2] / s], Math.atan2(s, -z[2]))
  return quatNormalize(quatMul(turn, q))
}
