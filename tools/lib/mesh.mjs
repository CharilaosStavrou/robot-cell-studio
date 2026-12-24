import { readFileSync } from 'node:fs'
import { MeshoptSimplifier } from 'meshoptimizer'
import { ShapeUtils, Vector2 } from 'three'

/** Reads an OBJ and welds it by position. Source normals are dropped and rebuilt later. */
export function readObj(file, scale = [1, 1, 1]) {
  const raw = []
  const index = []
  const remap = []
  const seen = new Map()
  const positions = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('v ')) {
      const p = line.trim().split(/\s+/).slice(1, 4).map((v, i) => Number(v) * scale[i])
      raw.push(p)
      const key = p.map((v) => Math.round(v * 1e6)).join(',')
      if (!seen.has(key)) {
        seen.set(key, positions.length / 3)
        positions.push(...p)
      }
      remap.push(seen.get(key))
    } else if (line.startsWith('f ')) {
      const face = line.trim().split(/\s+/).slice(1).map((t) => {
        const i = Number(t.split('/')[0])
        return remap[i < 0 ? raw.length + i : i - 1]
      })
      for (let k = 2; k < face.length; k++) {
        const t = [face[0], face[k - 1], face[k]]
        if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) index.push(...t)
      }
    }
  }
  return { positions: new Float32Array(positions), index: new Uint32Array(index) }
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

/** The points of a cloud that stick out furthest in 62 evenly spread directions. */
export function extremePoints(points) {
  const picked = new Set()
  const N = 62
  for (let i = 0; i < N; i++) {
    const z = 1 - (2 * (i + 0.5)) / N
    const r = Math.sqrt(1 - z * z)
    const a = i * Math.PI * (3 - Math.sqrt(5))
    const d = [r * Math.cos(a), r * Math.sin(a), z]
    let best = -Infinity
    let at = 0
    points.forEach((p, k) => {
      const s = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]
      if (s > best) [best, at] = [s, k]
    })
    picked.add(at)
  }
  return [...picked].map((k) => points[k].map((v) => Math.round(v * 1e5) / 1e5))
}
