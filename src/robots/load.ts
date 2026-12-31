import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three'
import type { Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { HumanoidId } from './humanoids.ts'
import type { ModelId } from './models.ts'
import { parts } from './models.ts'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
type AnyModel = ModelId | HumanoidId
const cache = new Map<AnyModel, Group>()
const running = new Map<AnyModel, Promise<Group>>()

export const loadedRobot = (id: AnyModel) => cache.get(id)

/** Loads a robot once. A failed download is forgotten, so trying again works. */
export function loadRobot(id: AnyModel, onProgress?: (fraction: number) => void): Promise<Group> {
  const ready = cache.get(id)
  if (ready) return Promise.resolve(ready)
  let job = running.get(id)
  if (!job) {
    job = loader
      .loadAsync(`/robots/${id}.glb`, (e) =>
        onProgress?.(Math.min(1, e.loaded / (id in parts ? parts[id as ModelId].geometry.bytes : e.total || Infinity))),
      )
      .then(async (gltf) => {
        await shade(gltf.scene)
        cache.set(id, gltf.scene)
        return gltf.scene
      })
      .finally(() => running.delete(id))
    running.set(id, job)
  }
  return job
}

/** Some files leave out how the surface reflects light. It is worked out here, once. */
async function shade(scene: Group): Promise<void> {
  const bare: Mesh[] = []
  scene.traverse((o) => o instanceof Mesh && !o.geometry.attributes.normal && bare.push(o))
  if (!bare.length) return
  const { creaseNormals } = await import('./normals.ts')
  for (const mesh of bare) {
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
  }
}
