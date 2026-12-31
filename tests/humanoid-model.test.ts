/**
 * Checks the converted humanoids against poses worked out by MuJoCo from the source models
 * (tools/reference_fk.py): 24 poses with the same tolerances as for the arms, with the pelvis
 * anywhere and turned any way.
 */
import { readFileSync, statSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import type { Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { bodyMass, bodyPoses, frameOf } from '../src/humanoid/body.ts'
import { bodySolids, selfTouch } from '../src/humanoid/touch.ts'
import { distance, norm, quatFromAxisAngle, quatMul, rotationError } from '../src/kinematics/math.ts'
import type { Quat, Vec3 } from '../src/kinematics/math.ts'
import { humanoidIds, humanoids } from '../src/robots/humanoids.ts'
import { creaseNormals } from '../src/robots/normals.ts'

interface Frame {
  pos: Vec3
  quat_wxyz: Quat
}
interface Fixture {
  mass: number
  joints: { name: string; axis: Vec3; range: [number, number] }[]
  poses: { q: number[]; root: Frame; links: Record<string, Frame>; com: Vec3; palms: Frame[]; soles: Frame[]; boxes?: Record<string, [Vec3, Vec3]> }[]
  rests: Record<'palms' | 'soles', { past: number; from: [number, number]; to: [number, number] }[]>
  collisions: { q: number[]; hits: [string, string][]; distance: number }[]
}
const xyzw = ([w, x, y, z]: Quat): Quat => [x, y, z, w]
const poseOf = (f: Frame) => ({ pos: f.pos, quat: xyzw(f.quat_wxyz) })

describe.each(humanoidIds)('%s', (id) => {
  const model = humanoids[id]
  const fixture: Fixture = JSON.parse(readFileSync(`tests/fixtures/${id}.json`, 'utf8'))
  const file = `public/robots/${id}.glb`
  let robot: Node

  beforeAll(async () => {
    await MeshoptDecoder.ready
    const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(file)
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

  it('knows which joints form the legs, arms, waist, neck and fingers', () => {
    const { legs, arms, waist, neck, fingers } = model.groups
    expect(legs.map((l) => l.length)).toEqual([6, 6])
    expect(arms.map((a) => a.length)).toEqual([7, 7])
    expect(waist).toHaveLength(3)
    expect(neck).toHaveLength(id === 'apollo' ? 3 : 0)
    // The fingers of Apollo are fixed in the source model, and none are invented here.
    expect(fingers.map((f) => f.length)).toEqual(id === 'apollo' ? [0, 0] : [7, 7])
    expect([legs, arms, waist, neck, fingers].flat(2).sort((a, b) => a - b)).toEqual(model.joints.map((_, i) => i))
  })

  it('puts every link, palm and sole where MuJoCo puts them, in every pose', () => {
    expect(fixture.poses).toHaveLength(24)
    for (const pose of fixture.poses) {
      const got = bodyPoses(model, { root: poseOf(pose.root), q: pose.q })
      const same = (a: { pos: Vec3; quat: Quat }, ref: Frame) => {
        expect(distance(a.pos, ref.pos)).toBeLessThan(1e-6)
        expect(norm(rotationError(a.quat, xyzw(ref.quat_wxyz)))).toBeLessThan(1e-6)
      }
      model.links.forEach((link, i) => same(got[i], pose.links[link.name]))
      for (const kind of ['palms', 'soles'] as const) model[kind].forEach((f, side) => same(frameOf(got, f), pose[kind][side]))
    }
  })

  it('has the mass and the centre of mass that MuJoCo works out', () => {
    for (const pose of fixture.poses) {
      const { kg, at } = bodyMass(model, bodyPoses(model, { root: poseOf(pose.root), q: pose.q }))
      expect(kg).toBeCloseTo(fixture.mass, 6)
      expect(distance(at, pose.com)).toBeLessThan(1e-6)
    }
  })

  it('has soles and palms that really rest on what they touch', () => {
    for (const kind of ['palms', 'soles'] as const) {
      for (const { past, from, to } of fixture.rests[kind]) {
        // No point of the source mesh goes past the plane, and the part lies on it in more than one place.
        expect(Math.abs(past)).toBeLessThan(0.0005)
        expect(Math.hypot(to[0] - from[0], to[1] - from[1])).toBeGreaterThan(0.08)
      }
    }
  })

  it('has a GLB whose geometry matches the source within 1 mm when the joints move', () => {
    let boxes = 0
    let worst = 0
    for (const pose of fixture.poses.filter((p) => p.boxes)) {
      const walk = (node: Node, parent: Matrix4) => {
        const link = model.links.findIndex((l) => node.getName() === `link_${l.name}`)
        let [t, r] = [node.getTranslation() as Vec3, node.getRotation() as Quat]
        if (link === 0) ({ pos: t, quat: r } = poseOf(pose.root))
        const joint = link < 0 ? null : model.links[link].joint
        if (joint !== null) r = quatMul(r, quatFromAxisAngle(model.joints[joint].axis, pose.q[joint]))
        const world = parent.clone().multiply(new Matrix4().compose(new Vector3(...t), new Quaternion(...r), new Vector3(...node.getScale())))
        const mesh = node.getMesh()
        if (mesh) {
          const min = new Vector3(Infinity, Infinity, Infinity)
          const max = min.clone().negate()
          const p = new Vector3()
          for (const prim of mesh.listPrimitives()) {
            const position = prim.getAttribute('POSITION')!
            const at: number[] = []
            for (let v = 0; v < position.getCount(); v++) {
              position.getElement(v, at)
              p.set(at[0], at[1], at[2]).applyMatrix4(world)
              min.min(p)
              max.max(p)
            }
          }
          const [lo, hi] = pose.boxes![node.getName().replace('visual_', '')]
          for (const k of [0, 1, 2]) worst = Math.max(worst, Math.abs(min.getComponent(k) - lo[k]), Math.abs(max.getComponent(k) - hi[k]))
          boxes++
        }
        node.listChildren().forEach((c) => walk(c, world))
      }
      robot.listChildren().forEach((c) => walk(c, new Matrix4()))
    }
    console.log(`${id}: the boxes around ${boxes} meshes differ by ${(worst * 1000).toFixed(2)} mm at most`)
    expect(boxes).toBe(6 * model.links.filter((l) => l.shapes.length > 0).length)
    expect(worst).toBeLessThan(1e-3)
  })

  it('stays small enough to load on a phone', () => {
    expect(statSync(file).size).toBeLessThan(1_500_000)
    expect(statSync(file).size).toBe(model.geometry.bytes)
  })

  it('finds the self collisions that the exact meshes have', () => {
    // Links one or two joints apart sit inside the same shoulder, hip or wrist, and are not checked.
    const checked = new Set(model.selfPairs.map(([a, b]) => `${model.links[a].name} ${model.links[b].name}`))
    const root = { pos: [0, 0, 0] as Vec3, quat: [0, 0, 0, 1] as Quat }
    const warns = (q: number[]) => selfTouch(model, bodySolids(model, bodyPoses(model, { root, q }))).length > 0
    const real = fixture.collisions.filter((c) => c.hits.some((h) => checked.has(h.join(' '))))
    const clear = fixture.collisions.filter((c) => !c.hits.length)
    const found = real.filter((c) => warns(c.q)).length
    const early = clear.filter((c) => warns(c.q))
    const closest = Math.max(0, ...early.map((c) => c.distance)) * 1000
    console.log(`${id}: found ${found} of ${real.length} real collisions, ${early.length} early warnings in ${clear.length} clear poses (at most ${closest.toFixed(0)} mm away)`)
    expect(real.length).toBeGreaterThan(30)
    expect(found).toBeGreaterThanOrEqual(real.length * 0.95)
    expect(closest).toBeLessThan(20)
    expect(warns(model.ready)).toBe(false)
  })
})

describe('G1 chest', () => {
  it('carries no brand lettering', () => {
    expect(humanoids.g1.source.hiddenLettering).toEqual(['logo_link'])
  })
})

describe('surface directions', () => {
  it('keeps the edges of a block sharp, and a flat face in one piece', () => {
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1, (i >> 1) & 1, i >> 2])
    const faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
    const { positions, normals } = creaseNormals(corners, faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]))
    expect(positions.length / 3).toBe(24)
    for (let i = 0; i < normals.length; i += 3) expect(Math.max(...normals.slice(i, i + 3).map(Math.abs))).toBeCloseTo(1, 6)
  })
})
