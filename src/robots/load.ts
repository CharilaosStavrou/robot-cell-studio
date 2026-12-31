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
        // The files of the humanoids leave out how the surface reflects light.
        if (id in parts === false) (await import('./normals.ts')).shade(gltf.scene)
        cache.set(id, gltf.scene)
        return gltf.scene
      })
      .finally(() => running.delete(id))
    running.set(id, job)
  }
  return job
}
