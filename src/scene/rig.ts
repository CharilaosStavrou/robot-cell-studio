import { Mesh, Quaternion, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { PartModel } from '../kinematics/model.ts'
import { tintMesh } from './tint.ts'

export interface Rig {
  base: Object3D
  pose: (q: readonly number[]) => void
  /** The object that moves with a link. */
  link: (index: number) => Object3D
  /** Shows the given links in red. */
  mark: (links: ReadonlySet<number>) => void
}

const axis = new Vector3()
const turn = new Quaternion()

/** Copies a loaded robot (sharing its geometry) and returns a function that poses it. */
export function createRig(scene: Object3D, model: PartModel): Rig {
  const base = scene.getObjectByName(`link_${model.links[0].name}`)!.clone(true)
  const meshes: { mesh: Mesh; link: number }[] = []
  const collect = (o: Object3D, link: number) => {
    const own = model.links.findIndex((l) => o.name === `link_${l.name}`)
    const at = own < 0 ? link : own
    if (o instanceof Mesh) {
      o.castShadow = o.receiveShadow = true
      meshes.push({ mesh: o, link: at })
    }
    o.children.forEach((c) => collect(c, at))
  }
  collect(base, 0)
  const moving = model.links.flatMap((link) => {
    if (link.joint === null) return []
    const node = base.getObjectByName(`link_${link.name}`)
    if (!node) throw new Error(`${model.id}: link ${link.name} is missing from the 3D model`)
    return [{ node, rest: new Quaternion(...link.quat), joint: link.joint }]
  })
  return {
    base,
    link: (index) => base.getObjectByName(`link_${model.links[index].name}`) ?? base,
    mark: (links) => meshes.forEach(({ mesh, link }) => tintMesh(mesh, links.has(link))),
    pose(q) {
      for (const { node, rest, joint } of moving) {
        axis.fromArray(model.joints[joint].axis)
        node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(axis, q[joint]))
      }
    },
  }
}
