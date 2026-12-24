import { Color, Mesh, MeshStandardMaterial } from 'three'
import type { Material, Object3D } from 'three'
import { colors } from './theme.ts'

const reds = new WeakMap<Material, Material>()
const originals = new WeakMap<Mesh, Material>()
const RED = new Color(colors.bad)

function red(material: Material): Material {
  let made = reds.get(material)
  if (!made) {
    const copy = material.clone()
    if (copy instanceof MeshStandardMaterial) {
      copy.color.lerp(RED, 0.72)
      copy.emissive.copy(RED)
      copy.emissiveIntensity = 0.22
    }
    made = copy
    reds.set(material, made)
  }
  return made
}

/** Colours a mesh red, or gives it back its own material. */
export function tintMesh(mesh: Mesh, bad: boolean) {
  const known = originals.get(mesh)
  const own = known && mesh.material === reds.get(known) ? known : (mesh.material as Material)
  originals.set(mesh, own)
  mesh.material = bad ? red(own) : own
}
export const tint = (root: Object3D, bad: boolean) => root.traverse((o) => o instanceof Mesh && tintMesh(o, bad))
