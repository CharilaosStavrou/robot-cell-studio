/**
 * Works out how the surface of a model reflects light. The humanoid files leave this out,
 * because it takes two thirds of the space and follows from the shape alone.
 */
import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three'
import type { Object3D } from 'three'

/** Edges sharper than this stay sharp; the rest looks smooth. */
const CREASE = Math.cos((32 * Math.PI) / 180)

export interface Shaded {
  positions: Float32Array
  normals: Float32Array
  index: Uint32Array
}

/** Points are doubled where an edge is sharp, so that each side gets its own direction. */
export function creaseNormals(positions: ArrayLike<number>, index: ArrayLike<number>): Shaded {
  const corners = index.length
  const count = positions.length / 3
  // For every triangle: its direction, as long as twice its area, and the same with length one.
  const area = new Float32Array(corners)
  const flat = new Float32Array(corners)
  for (let t = 0; t < corners; t += 3) {
    const a = 3 * index[t], b = 3 * index[t + 1], c = 3 * index[t + 2]
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2]
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    const l = Math.sqrt(x * x + y * y + z * z) || 1
    area[t] = x
    area[t + 1] = y
    area[t + 2] = z
    flat[t] = x / l
    flat[t + 1] = y / l
    flat[t + 2] = z / l
  }
  // The triangles around every point, one after the other.
  const start = new Uint32Array(count + 1)
  for (let i = 0; i < corners; i++) start[index[i] + 1]++
  for (let v = 0; v < count; v++) start[v + 1] += start[v]
  const around = new Uint32Array(corners)
  const fill = start.slice(0, count)
  for (let i = 0; i < corners; i++) around[fill[index[i]]++] = i - (i % 3)

  const outP: number[] = []
  const outN: number[] = []
  const outI = new Uint32Array(corners)
  /** The first copy of every point, and for every copy the next one of the same point. */
  const first = new Int32Array(count).fill(-1)
  const next: number[] = []
  for (let i = 0; i < corners; i++) {
    const v = index[i]
    const t = i - (i % 3)
    let x = 0, y = 0, z = 0
    for (let k = start[v]; k < start[v + 1]; k++) {
      const o = around[k]
      if (o !== t && flat[t] * flat[o] + flat[t + 1] * flat[o + 1] + flat[t + 2] * flat[o + 2] < CREASE) continue
      x += area[o]
      y += area[o + 1]
      z += area[o + 2]
    }
    const l = Math.sqrt(x * x + y * y + z * z) || 1
    x /= l
    y /= l
    z /= l
    let id = first[v]
    while (id >= 0 && outN[3 * id] * x + outN[3 * id + 1] * y + outN[3 * id + 2] * z < 0.9999) id = next[id]
    if (id < 0) {
      id = next.length
      next.push(first[v])
      first[v] = id
      outP.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2])
      outN.push(x, y, z)
    }
    outI[i] = id
  }
  return { positions: new Float32Array(outP), normals: new Float32Array(outN), index: outI }
}

/** Adds what is missing to every mesh of a model, once after it has loaded. */
export function shade(scene: Object3D) {
  scene.traverse((mesh) => {
    if (!(mesh instanceof Mesh) || mesh.geometry.attributes.normal) return
    const from = mesh.geometry.attributes.position
    const points = new Float32Array(from.count * 3)
    for (let i = 0; i < from.count; i++) points.set([from.getX(i), from.getY(i), from.getZ(i)], 3 * i)
    const { positions, normals, index } = creaseNormals(points, mesh.geometry.index!.array)
    mesh.geometry = new BufferGeometry()
      .setAttribute('position', new BufferAttribute(positions, 3))
      .setAttribute('normal', new BufferAttribute(normals, 3))
      .setIndex(new BufferAttribute(index, 1))
    // The loader draws a file without them with flat faces.
    if (mesh.material instanceof MeshStandardMaterial) mesh.material.flatShading = false
  })
}
