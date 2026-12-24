/** Do two convex shapes touch? Each shape is the convex hull of a few points (GJK). */
import { cross, sub } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

const furthest = (points: readonly Vec3[], x: number, y: number, z: number): Vec3 => {
  let best = -Infinity
  let at = points[0]
  for (const p of points) {
    const s = p[0] * x + p[1] * y + p[2] * z
    if (s > best) {
      best = s
      at = p
    }
  }
  return at
}

/** Closest point to the origin on a segment or triangle, with the corners it depends on. */
function onSegment(a: Vec3, b: Vec3): [Vec3, Vec3[]] {
  const ab = sub(b, a)
  const l = dot(ab, ab)
  const t = l < 1e-24 ? 0 : -dot(a, ab) / l
  if (t <= 0) return [a, [a]]
  if (t >= 1) return [b, [b]]
  return [[a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t], [a, b]]
}
function onTriangle(a: Vec3, b: Vec3, c: Vec3): [Vec3, Vec3[]] {
  const n = cross(sub(b, a), sub(c, a))
  const l = dot(n, n)
  if (l > 1e-24) {
    const inside =
      dot(cross(sub(b, a), n), a) >= 0 && dot(cross(sub(c, b), n), b) >= 0 && dot(cross(sub(a, c), n), c) >= 0
    if (inside) {
      const k = dot(a, n) / l
      return [[n[0] * k, n[1] * k, n[2] * k], [a, b, c]]
    }
  }
  return nearest([onSegment(a, b), onSegment(b, c), onSegment(c, a)])
}
const nearest = (options: [Vec3, Vec3[]][]) =>
  options.reduce((m, o) => (dot(o[0], o[0]) < dot(m[0], m[0]) ? o : m))

/** Null when the tetrahedron holds the origin. */
function onTetrahedron(p: Vec3[]): [Vec3, Vec3[]] | null {
  const faces: [Vec3, Vec3[]][] = []
  for (const [i, j, k, other] of [[0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 3, 1], [1, 2, 3, 0]]) {
    const n = cross(sub(p[j], p[i]), sub(p[k], p[i]))
    const side = dot(n, sub(p[other], p[i]))
    // The origin is beyond this face, or the tetrahedron is flat.
    if (-dot(n, p[i]) * side <= 0) faces.push(onTriangle(p[i], p[j], p[k]))
  }
  return faces.length === 0 ? null : nearest(faces)
}

/** Distance between two convex shapes, 0 when they overlap. Gives up at `limit` and returns it. */
export function gap(a: readonly Vec3[], b: readonly Vec3[], limit = Infinity): number {
  let v = sub(a[0], b[0])
  let simplex: Vec3[] = [v]
  for (let it = 0; it < 40; it++) {
    const l = dot(v, v)
    if (l < 1e-14) return 0
    const w = sub(furthest(a, -v[0], -v[1], -v[2]), furthest(b, v[0], v[1], v[2]))
    const length = Math.sqrt(l)
    const bound = dot(v, w) / length // no pair of points is closer than this
    if (bound >= limit) return limit
    if (length - bound < 1e-6 || simplex.includes(w)) return length
    simplex.push(w)
    const next =
      simplex.length === 2
        ? onSegment(simplex[0], simplex[1])
        : simplex.length === 3
          ? onTriangle(simplex[0], simplex[1], simplex[2])
          : onTetrahedron(simplex)
    if (!next) return 0
    if (dot(next[0], next[0]) >= l) return length // no more progress: rounding
    ;[v, simplex] = next
  }
  return Math.sqrt(dot(v, v))
}

/** True when the shapes overlap. */
export const touches = (a: readonly Vec3[], b: readonly Vec3[]) => gap(a, b, 1e-9) < 1e-9
