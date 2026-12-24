/**
 * Checks the converted robots against poses computed by MuJoCo from the source models
 * (tools/reference_fk.py). Both the JSON used for the maths and the GLB used for the
 * picture are checked, because either one could be wrong alone.
 */
import { readFileSync, statSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import type { Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { linkPoses, toolPose } from '../src/kinematics/fk.ts'
import { distance, norm, quatFromAxisAngle, quatMul, rotationError } from '../src/kinematics/math.ts'
import type { Quat, Vec3 } from '../src/kinematics/math.ts'
import { models, robotIds } from '../src/robots/models.ts'

interface Frame {
  pos: Vec3
  quat_wxyz: Quat
}
interface Fixture {
  joints: { name: string; axis: Vec3; range: [number, number] }[]
  poses: { q: number[]; links: Record<string, Frame>; tool: Frame; boxes?: Record<string, [Vec3, Vec3]> }[]
}
const xyzw = ([w, x, y, z]: Quat): Quat => [x, y, z, w]

describe.each(robotIds)('%s', (id) => {
  const model = models[id]
  const fixture: Fixture = JSON.parse(readFileSync(`tests/fixtures/${id}.json`, 'utf8'))
  const file = `public/robots/${id}.glb`
  let robot: Node

  beforeAll(async () => {
    await MeshoptDecoder.ready
    const doc = await new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
      .read(file)
    robot = doc.getRoot().listScenes()[0].listChildren()[0]
  })

  it('has the joints, axes and limits of the source', () => {
    expect(model.joints.map((j) => j.name)).toEqual(fixture.joints.map((j) => j.name))
    model.joints.forEach((j, i) => {
      j.axis.forEach((v, k) => expect(v).toBeCloseTo(fixture.joints[i].axis[k], 8))
      expect(j.min).toBeCloseTo(fixture.joints[i].range[0], 8)
      expect(j.max).toBeCloseTo(fixture.joints[i].range[1], 8)
    })
  })

  it('puts every link and the tool where MuJoCo puts them, in 24 poses', () => {
    expect(fixture.poses.length).toBe(24)
    for (const pose of fixture.poses) {
      const got = linkPoses(model, pose.q)
      model.links.forEach((link, i) => {
        const ref = pose.links[link.name]
        expect(distance(got[i].pos, ref.pos)).toBeLessThan(1e-6)
        expect(norm(rotationError(got[i].quat, xyzw(ref.quat_wxyz)))).toBeLessThan(1e-6)
      })
      const tool = toolPose(model, pose.q)
      expect(distance(tool.pos, pose.tool.pos)).toBeLessThan(1e-6)
      expect(norm(rotationError(tool.quat, xyzw(pose.tool.quat_wxyz)))).toBeLessThan(1e-6)
    }
  })

  it('has a GLB whose geometry matches the source within 1 mm when the joints move', () => {
    let boxes = 0
    for (const pose of fixture.poses.filter((p) => p.boxes)) {
      const walk = (node: Node, parent: Matrix4) => {
        const link = model.links.find((l) => node.getName() === `link_${l.name}`)
        let r = node.getRotation() as Quat
        if (link && link.joint !== null) {
          r = quatMul(r, quatFromAxisAngle(model.joints[link.joint].axis, pose.q[link.joint]))
        }
        const world = parent
          .clone()
          .multiply(
            new Matrix4().compose(
              new Vector3(...node.getTranslation()),
              new Quaternion(...r),
              new Vector3(...node.getScale()),
            ),
          )
        const mesh = node.getMesh()
        if (mesh) {
          const min = new Vector3(Infinity, Infinity, Infinity)
          const max = min.clone().negate()
          for (const prim of mesh.listPrimitives()) {
            const position = prim.getAttribute('POSITION')!
            for (let v = 0; v < position.getCount(); v++) {
              const p = new Vector3(...(position.getElement(v, []) as unknown as Vec3)).applyMatrix4(world)
              min.min(p)
              max.max(p)
            }
          }
          const [lo, hi] = pose.boxes![node.getName().replace('visual_', '')]
          expect(min.distanceTo(new Vector3(...lo))).toBeLessThan(1e-3)
          expect(max.distanceTo(new Vector3(...hi))).toBeLessThan(1e-3)
          boxes++
        }
        node.listChildren().forEach((c) => walk(c, world))
      }
      // Skip the Y-up root so the result is in the source frame.
      robot.listChildren().forEach((c) => walk(c, new Matrix4()))
    }
    expect(boxes).toBe(6 * model.links.length)
  })

  it('stays small enough to load on a phone', () => {
    expect(statSync(file).size).toBeLessThan(1_000_000)
    expect(statSync(file).size).toBe(model.geometry.bytes)
  })
})

/** Edges used by one triangle only, as pairs of points: the rim of any hole. */
function rims(positions: Float32Array, index: ArrayLike<number>) {
  const id = new Map<string, number>()
  const points: Vec3[] = []
  const at = (i: number) => {
    const p = [...positions.subarray(3 * i, 3 * i + 3)] as Vec3
    const key = p.map((v) => Math.round(v * 5e4)).join()
    if (!id.has(key)) id.set(key, points.push(p) - 1)
    return id.get(key)!
  }
  const uses = new Map<string, number>()
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [at(index[t]), at(index[t + 1]), at(index[t + 2])]
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      const key = i < j ? `${i},${j}` : `${j},${i}`
      uses.set(key, (uses.get(key) ?? 0) + 1)
    }
  }
  return [...uses].filter(([, n]) => n === 1).map(([key]) => key.split(',').map((i) => points[Number(i)]))
}

describe('brand lettering', () => {
  it('leaves no letter-shaped holes in the CRX-5iA forearm', async () => {
    const doc = await new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
      .read('public/robots/crx5ia.glb')
    const node = doc.getRoot().listNodes().find((n) => n.getName() === `visual_${models.crx5ia.links[4].name}`)!
    const shift = node.getTranslation()
    const size = node.getScale()[0]
    const parts = node.getMesh()!.listPrimitives()
    expect(parts.map((p) => p.getMaterial()!.getName())).toEqual(['white'])
    const position = parts[0].getAttribute('POSITION')!
    const points = new Float32Array(position.getCount() * 3)
    for (let i = 0; i < position.getCount(); i++) {
      points.set(position.getElement(i, []).map((v, k) => v * size + shift[k]), 3 * i)
    }
    // The text ran along both sides of the forearm, 0.137 to 0.329 m from the elbow.
    const holes = rims(points, parts[0].getIndices()!.getArray()!).filter((edge) =>
      edge.every((p) => p[0] > 0.13 && p[0] < 0.335 && Math.abs(p[2]) < 0.015),
    )
    expect(holes).toHaveLength(0)
  })
})
