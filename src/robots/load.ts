import type { Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { RobotId } from './models.ts'
import { models } from './models.ts'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<RobotId, Group>()
const running = new Map<RobotId, Promise<Group>>()

export const loadedRobot = (id: RobotId) => cache.get(id)

/** Loads a robot once. A failed download is forgotten, so trying again works. */
export function loadRobot(id: RobotId, onProgress?: (fraction: number) => void): Promise<Group> {
  const ready = cache.get(id)
  if (ready) return Promise.resolve(ready)
  let job = running.get(id)
  if (!job) {
    job = loader
      .loadAsync(`/robots/${id}.glb`, (e) =>
        onProgress?.(Math.min(1, e.loaded / models[id].geometry.bytes)),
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
