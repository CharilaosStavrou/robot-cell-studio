import { readFileSync } from 'node:fs'
import { XMLParser } from 'fast-xml-parser'
import { MeshoptSimplifier } from 'meshoptimizer'
import { Box3, ShapeUtils, Vector2, Vector3 } from 'three'
import { ConvexHull } from 'three/addons/math/ConvexHull.js'

/** Collects triangles and joins points that share a position. Source normals are rebuilt later. */
function welder() {
  const positions = []
  const index = []
  const seen = new Map()
  const point = (p) => {
    const key = p.map((v) => Math.round(v * 1e6)).join(',')
    if (!seen.has(key)) {
      seen.set(key, positions.length / 3)
      positions.push(...p)
    }
    return seen.get(key)
  }
  return {
    point,
    /** A flat polygon, given by the ids of its corners. */
    face(ids) {
      for (let k = 2; k < ids.length; k++) {
        const t = [ids[0], ids[k - 1], ids[k]]
        if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) index.push(...t)
      }
    },
    done: () => ({ positions: new Float32Array(positions), index: new Uint32Array(index) }),
  }
}

export function readObj(file, scale = [1, 1, 1]) {
  const weld = welder()
  const ids = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const parts = line.trim().split(/\s+/)
    if (parts[0] === 'v') ids.push(weld.point(parts.slice(1, 4).map((v, i) => Number(v) * scale[i])))
    else if (parts[0] === 'f') {
      weld.face(
        parts.slice(1).map((t) => {
          const i = Number(t.split('/')[0])
          return ids[i < 0 ? ids.length + i : i - 1]
        }),
      )
    }
  }
  return weld.done()
}

/** Binary STL. */
export function readStl(file, scale = [1, 1, 1]) {
  const data = readFileSync(file)
  const count = data.readUInt32LE(80)
  if (data.length !== 84 + 50 * count) throw new Error(`${file}: not a binary STL`)
  const weld = welder()
  for (let t = 0; t < count; t++) {
    const at = 84 + 50 * t + 12
    weld.face([0, 1, 2].map((c) => weld.point([0, 1, 2].map((k) => data.readFloatLE(at + 12 * c + 4 * k) * scale[k]))))
  }
  return weld.done()
}

const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])
const numbers = (v) => String(v['#text'] ?? v).trim().split(/\s+/).map(Number)

/** COLLADA, as Blender writes it: one geometry in metres, Z up. Returns one part per material. */
export function readDae(file, scale = [1, 1, 1]) {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false }).parse(
    readFileSync(file, 'utf8'),
  ).COLLADA
  if (doc.asset.up_axis !== 'Z_UP' || Number(doc.asset.unit.meter) !== 1) throw new Error(`${file}: other axes or units`)
  const shown = list(doc.library_visual_scenes.visual_scene.node).filter((n) => n.instance_geometry)
  const geometries = list(doc.library_geometries.geometry)
  if (shown.length !== 1 || geometries.length !== 1) throw new Error(`${file}: expected one geometry`)
  const matrix = numbers(shown[0].matrix)
  if (matrix.some((v, i) => v !== (i % 5 === 0 ? 1 : 0))) throw new Error(`${file}: the geometry is moved in its scene`)

  const { mesh } = geometries[0]
  const position = list(mesh.vertices.input).find((i) => i.semantic === 'POSITION').source.slice(1)
  const xyz = numbers(list(mesh.source).find((s) => s.id === position).float_array)
  const parts = {}
  for (const group of [...list(mesh.polylist), ...list(mesh.triangles)]) {
    parts[group.material] = () => {
      const inputs = list(group.input)
      const stride = Math.max(...inputs.map((i) => Number(i.offset))) + 1
      const offset = Number(inputs.find((i) => i.semantic === 'VERTEX').offset)
      const p = numbers(group.p)
      const sizes = group.vcount ? numbers(group.vcount) : Array(Number(group.count)).fill(3)
      const weld = welder()
      let at = 0
      for (const size of sizes) {
        const ids = []
        for (let k = 0; k < size; k++, at++) {
          const v = p[at * stride + offset]
          ids.push(weld.point([0, 1, 2].map((c) => xyz[3 * v + c] * scale[c])))
        }
        weld.face(ids)
      }
      return weld.done()
    }
  }
  return parts
}

/** Closed cylinder along Z, centred on the origin. */
export function cylinder(radius, length, sides = 64) {
  const weld = welder()
  const ring = (z) =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * 2 * Math.PI
      return weld.point([radius * Math.cos(a), radius * Math.sin(a), z])
    })
  const [low, high] = [ring(-length / 2), ring(length / 2)]
  low.forEach((id, i) => weld.face([id, low[(i + 1) % sides], high[(i + 1) % sides], high[i]]))
  weld.face(high)
  weld.face([...low].reverse())
  return weld.done()
}

/**
 * Pushes raised letters down to the surface around them. The points of the letters move from
 * one level to the other, in the part as well, so the walls of the letters close up.
 */
export function pressLetters(part, letters, { axis, levels }) {
  const at = (m, i) => [...m.positions.subarray(3 * i, 3 * i + 3)].map((v) => Math.round(v * 1e5)).join()
  const raised = new Set(letters.flatMap((m) => Array.from({ length: m.positions.length / 3 }, (_, i) => at(m, i))))
  return [part, ...letters].map((m) => {
    const positions = m.positions.slice()
    for (let i = 0; i < positions.length / 3; i++) {
      const level = levels.find(([from]) => Math.abs(positions[3 * i + axis] - from) < 2e-4)
      if (level && raised.has(at(m, i))) positions[3 * i + axis] = level[1]
    }
    return { positions, index: m.index }
  })
}

/** Removes loose pieces that lie completely inside a box, such as letters stuck onto a part. */
export function dropPieces(part, [lo, hi]) {
  const inside = (i) => [0, 1, 2].every((k) => part.positions[3 * i + k] > lo[k] && part.positions[3 * i + k] < hi[k])
  const pieces = islands(part.index)
  const keep = pieces.filter((piece) => !piece.every((t) => t.every(inside)))
  if (keep.length === pieces.length) throw new Error('no loose piece lies inside the box')
  return { positions: part.positions, index: new Uint32Array(keep.flat(2)) }
}

/**
 * Lifts shallow engravings (up to 1 mm) in the `faces` largest flat faces of a part back to
 * the face. `inner` is how much of the face, from its centre, can hold an engraving.
 */
export function fillEngravings(part, faces = 1, inner = 0.92) {
  const positions = part.positions.slice()
  const at = (i) => new Vector3().fromArray(part.positions, 3 * i)
  const triangles = []
  for (let i = 0; i < part.index.length; i += 3) {
    const ids = [...part.index.subarray(i, i + 3)]
    const [a, b, c] = ids.map(at)
    const normal = b.clone().sub(a).cross(c.clone().sub(a))
    const area = normal.length() / 2
    if (area > 1e-12) triangles.push({ ids, a, normal: normal.normalize(), area })
  }
  triangles.sort((s, t) => t.area - s.area)
  let left = triangles
  for (let n = 0; n < faces; n++) {
    let best = { area: 0 }
    for (const { a, normal } of left.slice(0, 60)) {
      const flat = left.filter((t) => t.normal.dot(normal) > 0.9998 && t.ids.every((i) => Math.abs(at(i).sub(a).dot(normal)) < 6e-5))
      const area = flat.reduce((sum, t) => sum + t.area, 0)
      if (area > best.area) best = { area, flat, normal, a }
    }
    const { flat, normal, a } = best
    const corners = [...new Set(flat.flatMap((t) => t.ids))].map(at)
    const centre = new Box3().setFromPoints(corners).getCenter(new Vector3())
    centre.addScaledVector(normal, -centre.clone().sub(a).dot(normal))
    const radius = Math.max(...corners.map((p) => p.distanceTo(centre)))
    for (let i = 0; i < positions.length / 3; i++) {
      const p = at(i)
      const depth = a.clone().sub(p).dot(normal)
      const aside = p.clone().addScaledVector(normal, depth).distanceTo(centre)
      if (depth > 0 && depth < 1e-3 && aside < radius * inner) p.addScaledVector(normal, depth).toArray(positions, 3 * i)
    }
    left = left.filter((t) => t.a.distanceTo(centre) > radius * 1.5)
  }
  return { positions, index: part.index }
}

/** Joins meshes into one, so that they share one material. */
export function joinMeshes(meshes) {
  const weld = welder()
  for (const { positions, index } of meshes) {
    const ids = Array.from({ length: positions.length / 3 }, (_, i) => weld.point([...positions.subarray(3 * i, 3 * i + 3)]))
    for (let t = 0; t < index.length; t += 3) weld.face([ids[index[t]], ids[index[t + 1]], ids[index[t + 2]]])
  }
  return weld.done()
}

/**
 * Trims raised or inlaid letters flush with the part they sit in. Each letter's outline
 * is already an edge of that part, so the opening is closed with those same points.
 */
export function trimLetters(part, letters) {
  const positions = [...part.positions]
  const index = [...part.index]
  const keyOf = (p) => p.map((v) => Math.round(v * 1e6)).join(',')
  const known = new Map()
  for (let i = 0; i < positions.length / 3; i++) known.set(keyOf(positions.slice(3 * i, 3 * i + 3)), i)

  for (const mesh of letters) {
    const point = (i) => [...mesh.positions.subarray(3 * i, 3 * i + 3)]
    for (const triangles of islands(mesh.index)) {
      const loops = closedLoops(openEdges(triangles.flatMap(edgesOf))).map((loop) => loop.map(point))
      // Look at the letter from the side it is flattest in.
      const normal = [0, 0, 0]
      for (const t of triangles) {
        const [a, b, c] = t.map(point)
        const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])]
        for (let k = 0; k < 3; k++) normal[k] += u[(k + 1) % 3] * v[(k + 2) % 3] - u[(k + 2) % 3] * v[(k + 1) % 3]
      }
      const axis = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)))
      const flat = loops.map((loop) => loop.map((p) => new Vector2(p[(axis + 1) % 3], p[(axis + 2) % 3])))
      const order = flat.map((_, i) => i).sort((i, j) => Math.abs(ShapeUtils.area(flat[j])) - Math.abs(ShapeUtils.area(flat[i])))
      const points = order.flatMap((i) => loops[i])
      const points2 = order.flatMap((i) => flat[i])
      const [outer, ...inner] = order.map((i) => flat[i])
      const ids = points.map((p) => {
        const id = known.get(keyOf(p))
        if (id === undefined) throw new Error('a letter does not share its outline with the part')
        return id
      })
      const cap = ShapeUtils.triangulateShape(outer, inner).map(([i, j, k]) => {
        const up = ShapeUtils.area([points2[i], points2[j], points2[k]]) > 0
        return [ids[i], ...(up === normal[axis] > 0 ? [ids[j], ids[k]] : [ids[k], ids[j]])]
      })
      // Points that line up from this side are skipped above, which leaves thin slits.
      let start = 0
      const rim = order.flatMap((i) => {
        const loop = ids.slice(start, (start += loops[i].length))
        return loop.map((id, n) => [loop[(n + 1) % loop.length], id])
      })
      for (const slit of closedLoops(openEdges([...cap.flatMap(edgesOf), ...rim]))) {
        const [first, ...rest] = slit.reverse()
        for (let n = 1; n < rest.length; n++) cap.push([first, rest[n - 1], rest[n]])
      }
      index.push(...cap.flat())
    }
  }
  return { positions: part.positions, index: new Uint32Array(index) }
}

/** Groups triangles that hang together. */
function islands(index) {
  const parent = new Map()
  const find = (x) => {
    while ((parent.get(x) ?? x) !== x) x = parent.get(x)
    return x
  }
  const triangles = []
  for (let t = 0; t < index.length; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]]
    triangles.push(tri)
    parent.set(find(tri[1]), find(tri[0]))
    parent.set(find(tri[2]), find(tri[0]))
  }
  const groups = new Map()
  for (const tri of triangles) {
    const root = find(tri[0])
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root).push(tri)
  }
  return [...groups.values()]
}

const edgesOf = ([a, b, c]) => [[a, b], [b, c], [c, a]]

/** Directed edges with no partner running the other way. */
function openEdges(edges) {
  const all = new Set(edges.map((e) => e.join(',')))
  return edges.filter(([a, b]) => !all.has(`${b},${a}`))
}

function closedLoops(edges) {
  const next = new Map()
  for (const [a, b] of edges) {
    if (next.has(a)) throw new Error('two outlines touch at one point')
    next.set(a, b)
  }
  const loops = []
  while (next.size > 0) {
    const loop = []
    let at = next.keys().next().value
    while (next.has(at)) {
      loop.push(at)
      const to = next.get(at)
      next.delete(at)
      at = to
    }
    loops.push(loop)
  }
  return loops
}

/** Removes triangles while staying within `error` metres. Open edges stay in place. */
export async function simplify(mesh, error) {
  await MeshoptSimplifier.ready
  const [index] = MeshoptSimplifier.simplify(mesh.index, mesh.positions, 3, 0, error, ['LockBorder', 'ErrorAbsolute'])
  return { positions: mesh.positions, index }
}
/** The same for meshes in many small pieces: the smallest may go, but the points that stick out furthest stay. */
export async function simplifyLoose({ positions, index }, error) {
  await MeshoptSimplifier.ready
  const lock = new Uint8Array(positions.length / 3)
  for (const d of OUTER) {
    let [best, at] = [-Infinity, 0]
    for (const v of index) {
      const s = positions[3 * v] * d[0] + positions[3 * v + 1] * d[1] + positions[3 * v + 2] * d[2]
      if (s > best) [best, at] = [s, v]
    }
    lock[at] = 1
  }
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(index, positions, 3, new Float32Array(0), 0, [], lock, 0, error, ['Prune', 'ErrorAbsolute'])
  return { positions, index: kept }
}

/**
 * Leaves out what nobody can ever see: triangles inside a link, hidden behind other parts of the
 * same link from every side. The link is looked at from many directions. A triangle stays when
 * its middle or all of its corners are in front in at least `least` of them, and so do its neighbours.
 */
export function visibleOnly(meshes, { directions = 160, pixels = 640, slack = 0.0008, least = 1 } = {}) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const { positions, index } of meshes) {
    for (const i of index) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], positions[3 * i + k])
        hi[k] = Math.max(hi[k], positions[3 * i + k])
      }
    }
  }
  const mid = lo.map((v, k) => (v + hi[k]) / 2)
  const radius = Math.hypot(...hi.map((v, k) => v - mid[k])) + 1e-4
  const size = pixels / (2 * radius)
  const depth = new Float32Array(pixels * pixels)
  const seen = meshes.map((m) => new Uint8Array(m.index.length / 3))
  for (const d of spread(directions)) {
    // Two axes across the direction of view.
    const a = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
    const u = unit([a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]])
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]
    const flat = meshes.map(({ positions: p }) => {
      const out = new Float32Array(p.length)
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i] - mid[0], y = p[i + 1] - mid[1], z = p[i + 2] - mid[2]
        out[i] = (x * u[0] + y * u[1] + z * u[2] + radius) * size
        out[i + 1] = (x * v[0] + y * v[1] + z * v[2] + radius) * size
        out[i + 2] = x * d[0] + y * d[1] + z * d[2]
      }
      return out
    })
    depth.fill(-Infinity)
    meshes.forEach(({ index }, m) => {
      const p = flat[m]
      for (let t = 0; t < index.length; t += 3) drawDepth(depth, pixels, p, 3 * index[t], 3 * index[t + 1], 3 * index[t + 2])
    })
    meshes.forEach(({ index }, m) => {
      const p = flat[m]
      const front = (x, y, z) => z > depth[Math.min(pixels - 1, y | 0) * pixels + Math.min(pixels - 1, x | 0)] - slack
      for (let t = 0; t < index.length; t += 3) {
        if (seen[m][t / 3] >= least) continue
        const i = 3 * index[t], j = 3 * index[t + 1], k = 3 * index[t + 2]
        const middle = front((p[i] + p[j] + p[k]) / 3, (p[i + 1] + p[j + 1] + p[k + 1]) / 3, (p[i + 2] + p[j + 2] + p[k + 2]) / 3)
        if (middle || (front(p[i], p[i + 1], p[i + 2]) && front(p[j], p[j + 1], p[j + 2]) && front(p[k], p[k + 1], p[k + 2]))) seen[m][t / 3]++
      }
    })
  }
  return meshes.map(({ positions, index }, m) => {
    const known = new Uint8Array(positions.length / 3)
    index.forEach((v, i) => seen[m][(i / 3) | 0] >= least && (known[v] = 1))
    const keep = []
    for (let t = 0; t < index.length; t += 3) {
      const corners = [index[t], index[t + 1], index[t + 2]]
      if (seen[m][t / 3] >= least || corners.filter((c) => known[c]).length > 1) keep.push(...corners)
    }
    return { positions, index: new Uint32Array(keep) }
  })
}
const unit = (v) => v.map((x) => x / Math.hypot(...v))

/** Draws one triangle into a depth picture. Larger is nearer. */
function drawDepth(depth, pixels, p, i, j, k) {
  const x0 = p[i], y0 = p[i + 1], z0 = p[i + 2]
  const ax = p[j] - x0, ay = p[j + 1] - y0, az = p[j + 2] - z0
  const bx = p[k] - x0, by = p[k + 1] - y0, bz = p[k + 2] - z0
  const area = ax * by - bx * ay
  if (Math.abs(area) < 1e-9) return
  const left = Math.max(0, Math.ceil(x0 + Math.min(0, ax, bx) - 0.5))
  const right = Math.min(pixels - 1, Math.floor(x0 + Math.max(0, ax, bx) - 0.5))
  const top = Math.max(0, Math.ceil(y0 + Math.min(0, ay, by) - 0.5))
  const bottom = Math.min(pixels - 1, Math.floor(y0 + Math.max(0, ay, by) - 0.5))
  for (let y = top; y <= bottom; y++) {
    const dy = y + 0.5 - y0
    for (let x = left; x <= right; x++) {
      const dx = x + 0.5 - x0
      const b = (dx * by - bx * dy) / area
      const c = (ax * dy - dx * ay) / area
      if (b < 0 || c < 0 || b + c > 1) continue
      const z = z0 + b * az + c * bz
      const at = y * pixels + x
      if (z > depth[at]) depth[at] = z
    }
  }
}

/** Splits vertices at edges sharper than `creaseDeg` and gives the rest smooth normals. */
export function withCreaseNormals(mesh, creaseDeg = 32) {
  const { positions: P, index: I } = mesh
  const cos = Math.cos((creaseDeg * Math.PI) / 180)
  const triangles = I.length / 3
  const area = new Float32Array(I.length)
  const unit = new Float32Array(I.length)
  const around = new Map()
  for (let t = 0; t < triangles; t++) {
    const [a, b, c] = [I[3 * t] * 3, I[3 * t + 1] * 3, I[3 * t + 2] * 3]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    for (let k = 0; k < 3; k++) {
      area[3 * t + k] = n[k]
      unit[3 * t + k] = n[k] / l
      const vertex = I[3 * t + k]
      if (!around.has(vertex)) around.set(vertex, [])
      around.get(vertex).push(t)
    }
  }
  const outP = []
  const outN = []
  const outI = new Uint32Array(I.length)
  const seen = new Map()
  for (let t = 0; t < triangles; t++) {
    for (let k = 0; k < 3; k++) {
      const vertex = I[3 * t + k]
      const n = [0, 0, 0]
      for (const o of around.get(vertex)) {
        const dot = unit[3 * t] * unit[3 * o] + unit[3 * t + 1] * unit[3 * o + 1] + unit[3 * t + 2] * unit[3 * o + 2]
        if (dot >= cos || o === t) for (let d = 0; d < 3; d++) n[d] += area[3 * o + d]
      }
      const l = Math.hypot(...n) || 1
      const m = n.map((x) => x / l)
      const key = `${vertex}|${m.map((x) => Math.round(x * 200)).join(',')}`
      let id = seen.get(key)
      if (id === undefined) {
        id = outP.length / 3
        seen.set(key, id)
        outP.push(P[3 * vertex], P[3 * vertex + 1], P[3 * vertex + 2])
        outN.push(...m)
      }
      outI[3 * t + k] = id
    }
  }
  return { positions: new Float32Array(outP), normals: new Float32Array(outN), index: outI }
}

const spread = (count) =>
  Array.from({ length: count }, (_, i) => {
    const z = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - z * z)
    const a = i * Math.PI * (3 - Math.sqrt(5))
    return [r * Math.cos(a), r * Math.sin(a), z]
  })
const FINE = spread(160)
const COARSE = spread(48)
const OUTER = spread(300)

/** The points of a cloud that stick out furthest in a set of evenly spread directions. */
function extremePoints(points, directions) {
  const picked = new Set()
  for (const d of directions) {
    let best = -Infinity
    let at = 0
    points.forEach((p, k) => {
      const s = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]
      if (s > best) [best, at] = [s, k]
    })
    picked.add(at)
  }
  return [...picked].map((k) => points[k])
}

/**
 * The plane a part rests on when it is laid down with the side `toward` first, such as the sole
 * of a foot or the inside of a hand: nothing sticks out past it. `at` is the middle of the area
 * that rests on it, and `outline` goes around everything within `thick` metres of it.
 */
export function restingPlane(points, toward, { within = 15, thick = 0.001 } = {}) {
  const aim = new Vector3(...toward).normalize()
  // Looked at closely on the side that matters, and roughly all around.
  const side = Math.cos(((within + 12) * Math.PI) / 180)
  const looks = [...spread(4000).filter((d) => aim.dot(new Vector3(...d)) > side), ...COARSE]
  const hull = new ConvexHull().setFromPoints(extremePoints(points, looks).map((p) => new Vector3(...p)))
  const groups = []
  for (const face of hull.faces) {
    if (face.normal.dot(aim) < Math.cos((within * Math.PI) / 180)) continue
    let edge = face.edge
    const corners = [0, 1, 2].map(() => ((edge = edge.next), edge.head().point))
    const middle = corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3)
    const known = groups.find((g) => g.normal.dot(face.normal) > 0.99985 && Math.abs(g.level - face.constant) < 6e-4)
    if (known) known.parts.push({ area: face.area, middle })
    else groups.push({ normal: face.normal, level: face.constant, parts: [{ area: face.area, middle }] })
  }
  const areaOf = (g) => g.parts.reduce((sum, p) => sum + p.area, 0)
  const best = groups.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a))
  const normal = best.normal.clone()
  const level = points.reduce((m, p) => Math.max(m, normal.x * p[0] + normal.y * p[1] + normal.z * p[2]), -Infinity)
  const at = new Vector3()
  for (const { area, middle } of best.parts) at.addScaledVector(middle, area / areaOf(best))
  at.addScaledVector(normal, level - at.dot(normal))
  const near = points.filter((p) => level - (normal.x * p[0] + normal.y * p[1] + normal.z * p[2]) < thick)
  return { normal: normal.toArray(), at: at.toArray(), near, area: areaOf(best) }
}

/** Corners of the outline around points on a plane, counter-clockwise, without corners that add less than `tidy` metres. */
export function outlineOf(points, tidy = 0.001) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const half = (list) => {
    const out = []
    for (const p of list) {
      while (out.length > 1 && turn(out.at(-2), out.at(-1), p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  let ring = [...half(sorted), ...half([...sorted].reverse())]
  for (;;) {
    const off = ring.map((p, i) => {
      const [a, b] = [ring.at(i - 1), ring[(i + 1) % ring.length]]
      return Math.abs(turn(a, p, b)) / Math.hypot(b[0] - a[0], b[1] - a[1])
    })
    const least = off.indexOf(Math.min(...off))
    if (ring.length < 5 || off[least] > tidy) return ring
    ring = ring.filter((_, i) => i !== least)
  }
}

function hullVolume(points) {
  const hull = new ConvexHull().setFromPoints(extremePoints(points, FINE).map((p) => new Vector3(...p)))
  let volume = 0
  for (const face of hull.faces) {
    let edge = face.edge
    const [a, b, c] = [0, 1, 2].map(() => {
      const p = edge.head().point
      edge = edge.next
      return p
    })
    volume += a.dot(new Vector3().crossVectors(b, c)) / 6
  }
  return Math.abs(volume)
}

/** Cuts triangles at a plane. Returns the points on each side; both sides keep the cut. */
function cut(triangles, axis, at) {
  const sides = [[], []]
  for (const t of triangles) {
    const below = t.filter((p) => p[axis] <= at)
    if (below.length === 3) sides[0].push(t)
    else if (below.length === 0) sides[1].push(t)
    else {
      const polygons = [[], []]
      t.forEach((p, i) => {
        const q = t[(i + 1) % 3]
        polygons[p[axis] <= at ? 0 : 1].push(p)
        if (p[axis] <= at !== q[axis] <= at) {
          const k = (at - p[axis]) / (q[axis] - p[axis])
          const m = p.map((v, n) => v + (q[n] - v) * k)
          polygons[0].push(m)
          polygons[1].push(m)
        }
      })
      polygons.forEach((poly, s) => {
        for (let k = 2; k < poly.length; k++) sides[s].push([poly[0], poly[k - 1], poly[k]])
      })
    }
  }
  return sides
}

/**
 * Simplified shapes for collision checks: a link becomes a few convex pieces, cut where
 * that removes the most empty space. Each piece is stored as its extreme points.
 */
export function convexPieces(triangles, { most = 5, gain = 0.06 } = {}) {
  const piece = (t) => ({ t, volume: hullVolume(t.flat()) })
  const pieces = [piece(triangles)]
  const total = pieces[0].volume
  const splitOf = new Map()
  const bestSplit = (p) => {
    if (splitOf.has(p)) return splitOf.get(p)
    let best = { saved: 0 }
    for (const axis of [0, 1, 2]) {
      const values = p.t.flat().map((v) => v[axis])
      const [lo, hi] = [values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))]
      if (hi - lo < 0.02) continue
      for (let k = 1; k < 12; k++) {
        const sides = cut(p.t, axis, lo + ((hi - lo) * k) / 12)
        if (sides.some((s) => s.length < 4)) continue
        const halves = sides.map(piece)
        const saved = p.volume - halves[0].volume - halves[1].volume
        if (saved > best.saved) best = { saved, halves }
      }
    }
    splitOf.set(p, best)
    return best
  }
  while (pieces.length < most) {
    const at = pieces.map((p) => bestSplit(p).saved).reduce((m, v, i, all) => (v > all[m] ? i : m), 0)
    const { saved, halves } = bestSplit(pieces[at])
    if (!halves || saved < gain * total) break
    pieces.splice(at, 1, ...halves)
  }
  return pieces.map((p) =>
    extremePoints(p.t.flat(), COARSE).map((q) => q.map((v) => Math.round(v * 1e4) / 1e4)),
  )
}
