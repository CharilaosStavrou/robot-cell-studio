import type { Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { ModelId } from './models.ts'
import { parts } from './models.ts'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<ModelId, Group>()
const running = new Map<ModelId, Promise<Group>>()

export const loadedRobot = (id: ModelId) => cache.get(id)

/** Loads a robot once. A failed download is forgotten, so trying again works. */
export function loadRobot(id: ModelId, onProgress?: (fraction: number) => void): Promise<Group> {
  const ready = cache.get(id)
  if (ready) return Promise.resolve(ready)
  let job = running.get(id)
  if (!job) {
    job = loader
      .loadAsync(`/robots/${id}.glb`, (e) =>
        onProgress?.(Math.min(1, e.loaded / parts[id].geometry.bytes)),
      )
      .then((gltf) => {
        cache.set(id, gltf.scene)
        return gltf.scene
      })
      .finally(() => running.delete(id))
    running.set(id, job)
  }
  return job
}
