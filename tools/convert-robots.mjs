/**
 * Offline converter: MJCF robot -> public/robots/<id>.glb + src/robots/data/<id>.json
 *
 *   tools/fetch-sources.sh && npm run robots:convert
 *
 * The GLB holds one node per link, nested like the real arm, plus the visual meshes.
 * The JSON holds the joints, axes, limits and tool frame that the app computes with.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import { measureReach } from '../src/kinematics/ik.ts'
import { add, rotate, toRad } from '../src/kinematics/math.ts'
import { readMjcf } from './lib/mjcf.mjs'
import { extremePoints, readObj, simplify, trimLetters, withCreaseNormals } from './lib/mesh.mjs'
import { robots } from './robots.config.mjs'

const SIMPLIFY_ERROR = 0.00015 // 0.15 mm
const root = resolve(import.meta.dirname, '..')
const sources = process.env.ROBOT_SOURCES ?? join(root, '.cache/mujoco_menagerie')
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

async function convert(config) {
  const mjcf = readMjcf(join(sources, config.file), config)
  const lettering = config.lettering ?? {}
  const letters = Object.values(lettering).flat()

  const doc = new Document()
  doc.getRoot().getAsset().generator = 'Robot Cell Studio convert-robots'
  const buffer = doc.createBuffer()
  const scene = doc.createScene(config.id)
  // glTF is Y up, the source is Z up.
  const top = doc.createNode('robot').setRotation([-Math.SQRT1_2, 0, 0, Math.SQRT1_2])
  scene.addChild(top)

  const materials = {}
  const material = (name) => {
    if (materials[name]) return materials[name]
    const [r, g, b] = mjcf.materials[name]
    const finish = config.finish[name]
    if (!finish) throw new Error(`${config.id}: no finish for material "${name}"`)
    return (materials[name] = doc
      .createMaterial(name)
      .setBaseColorFactor([srgbToLinear(r), srgbToLinear(g), srgbToLinear(b), 1])
      .setRoughnessFactor(finish.roughness)
      .setMetallicFactor(finish.metalness))
  }

  const nodes = []
  const hulls = []
  let sourceTriangles = 0
  let triangles = 0
  for (const [i, link] of mjcf.links.entries()) {
    const node = doc.createNode(`link_${link.name}`).setTranslation(link.pos).setRotation(link.quat)
    nodes.push(node)
    ;(link.parent < 0 ? top : nodes[link.parent]).addChild(node)

    const mesh = doc.createMesh(`visual_${link.name}`)
    const cloud = []
    for (const geom of mjcf.geoms.filter((g) => g.link === i && !letters.includes(g.mesh))) {
      const read = (name) => readObj(mjcf.meshes[name].file, mjcf.meshes[name].scale)
      const obj = trimLetters(read(geom.mesh), (lettering[geom.mesh] ?? []).map(read))
      sourceTriangles += obj.index.length / 3
      const m = withCreaseNormals(await simplify(obj, SIMPLIFY_ERROR))
      triangles += m.index.length / 3
      for (let v = 0; v < m.positions.length; v += 3) {
        const p = add(geom.pos, rotate(geom.quat, [m.positions[v], m.positions[v + 1], m.positions[v + 2]]))
        const n = rotate(geom.quat, [m.normals[v], m.normals[v + 1], m.normals[v + 2]])
        m.positions.set(p, v)
        m.normals.set(n, v)
        cloud.push(p)
      }
      const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
      mesh.addPrimitive(
        doc
          .createPrimitive()
          .setIndices(accessor('SCALAR', m.index))
          .setAttribute('POSITION', accessor('VEC3', m.positions))
          .setAttribute('NORMAL', accessor('VEC3', m.normals))
          .setMaterial(material(geom.material)),
      )
    }
    // A separate child node, so mesh compression never touches the joint frames.
    node.addChild(doc.createNode(`visual_${link.name}`).setMesh(mesh))
    hulls.push(extremePoints(cloud))
  }

  await MeshoptEncoder.ready
  await doc.transform(dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 10 }))
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  const glb = join(root, 'public/robots', `${config.id}.glb`)
  await io.write(glb, doc)

  const model = {
    id: config.id,
    source: { repo: config.repo, commit: config.commit, file: config.file, hiddenLettering: letters },
    links: mjcf.links.map((l, i) => ({ ...l, hull: hulls[i] })),
    joints: mjcf.joints,
    tool: mjcf.tool,
    ready: config.ready.map(toRad),
    reach: null,
    geometry: { triangles, bytes: statSync(glb).size },
  }
  model.ready.forEach((v, i) => {
    const { min, max, name } = model.joints[i]
    if (v < min || v > max) throw new Error(`${config.id}: ready pose breaks the limit of ${name}`)
  })
  // Joint 1 turns about the vertical, so the reach centre is on that axis at joint 2 height.
  const height = model.links.slice(0, 3).reduce((z, l) => z + l.pos[2], 0)
  const center = [0, 0, height]
  model.reach = { center, radius: measureReach({ ...model, reach: { center, radius: 9 } }, center) }

  writeFileSync(join(root, 'src/robots/data', `${config.id}.json`), JSON.stringify(model) + '\n')
  console.log(
    `${config.id}: ${sourceTriangles} -> ${triangles} triangles, ${(model.geometry.bytes / 1024).toFixed(0)} kB, ` +
      `${model.joints.length} joints, flange reach ${(model.reach.radius * 1000).toFixed(1)} mm`,
  )
}

mkdirSync(join(root, 'public/robots'), { recursive: true })
mkdirSync(join(root, 'src/robots/data'), { recursive: true })
for (const config of robots) await convert(config)
