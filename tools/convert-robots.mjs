/**
 * Offline converter: MJCF or URDF robot -> public/robots/<id>.glb + src/robots/data/<id>.json
 *
 *   tools/fetch-sources.sh && npm run robots:convert
 *
 * The GLB holds one node per link, nested like the real arm, plus the visual meshes.
 * The JSON holds the joints, axes, limits, tool frame and simplified shapes that the app
 * computes with.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import { gap } from '../src/collision/gjk.ts'
import { linkPoses } from '../src/kinematics/fk.ts'
import { measureReach } from '../src/kinematics/ik.ts'
import { add, quatMul, rotate, toRad } from '../src/kinematics/math.ts'
import { readMjcf } from './lib/mjcf.mjs'
import { convexPieces, dropPieces, fillEngravings, joinMeshes, pressLetters, simplify, trimLetters, withCreaseNormals } from './lib/mesh.mjs'
import { readUrdf } from './lib/urdf.mjs'
import { robots } from './robots.config.mjs'

const SIMPLIFY_ERROR = 0.00015 // 0.15 mm
const root = resolve(import.meta.dirname, '..')
const sources = process.env.ROBOT_SOURCES ?? join(root, '.cache')
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

async function convert(config) {
  const source = config.file.endsWith('.xacro')
    ? readUrdf(join(sources, 'expanded', `${config.id}.urdf`), config)
    : readMjcf(join(sources, config.file), config)
  const lettering = config.lettering ?? {}
  const inlay = config.inlay ?? {}
  const letters = [...Object.values(lettering), ...Object.values(inlay)].flat()
  for (const name of letters) if (!source.meshes[name]) throw new Error(`${config.id}: no mesh "${name}"`)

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
    const [r, g, b] = source.materials[name]
    const finish = config.finish[name]
    if (!finish) throw new Error(`${config.id}: no finish for material "${name}"`)
    return (materials[name] = doc
      .createMaterial(name)
      .setBaseColorFactor([srgbToLinear(r), srgbToLinear(g), srgbToLinear(b), 1])
      .setRoughnessFactor(finish.roughness)
      .setMetallicFactor(finish.metalness))
  }

  const nodes = []
  const shapes = []
  let sourceTriangles = 0
  let triangles = 0
  for (const [i, link] of source.links.entries()) {
    const node = doc.createNode(`link_${link.name}`).setTranslation(link.pos).setRotation(link.quat)
    nodes.push(node)
    ;(link.parent < 0 ? top : nodes[link.parent]).addChild(node)

    const mesh = doc.createMesh(`visual_${link.name}`)
    const solid = []
    for (const geom of source.geoms.filter((g) => g.link === i && !letters.includes(g.mesh))) {
      const read = (name) => {
        const mesh = source.meshes[name].load()
        if (config.engraved?.[name]) return fillEngravings(mesh, config.engraved[name])
        return config.drop?.[name] ? dropPieces(mesh, config.drop[name]) : mesh
      }
      const plain = trimLetters(read(geom.mesh), (lettering[geom.mesh] ?? []).map(read))
      const extra = (inlay[geom.mesh] ?? []).map(read)
      const down = config.press?.[geom.mesh]
      const obj = extra.length ? joinMeshes(down ? pressLetters(plain, extra, down) : [plain, ...extra]) : plain
      sourceTriangles += obj.index.length / 3
      const m = withCreaseNormals(await simplify(obj, SIMPLIFY_ERROR))
      triangles += m.index.length / 3
      for (let v = 0; v < m.positions.length; v += 3) {
        const p = add(geom.pos, rotate(geom.quat, [m.positions[v], m.positions[v + 1], m.positions[v + 2]]))
        const n = rotate(geom.quat, [m.normals[v], m.normals[v + 1], m.normals[v + 2]])
        m.positions.set(p, v)
        m.normals.set(n, v)
      }
      const corner = (i) => [...m.positions.subarray(3 * i, 3 * i + 3)]
      for (let t = 0; t < m.index.length; t += 3) solid.push([0, 1, 2].map((k) => corner(m.index[t + k])))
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
    if (solid.length === 0) {
      shapes.push([])
      continue
    }
    // A separate child node, so mesh compression never touches the joint frames.
    node.addChild(doc.createNode(`visual_${link.name}`).setMesh(mesh))
    shapes.push(convexPieces(solid))
  }

  await MeshoptEncoder.ready
  await doc.transform(dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 10 }))
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  const glb = join(root, 'public/robots', `${config.id}.glb`)
  await io.write(glb, doc)

  const kind = config.kind ?? 'arm'
  const model = {
    id: config.id,
    source: { repo: config.repo, commit: config.commit, file: config.file, hiddenLettering: letters },
    links: source.links.map((l, i) => ({ ...l, shapes: shapes[i] })),
    joints: source.joints,
    ...(source.tool && { tool: source.tool }),
    geometry: { triangles, bytes: statSync(glb).size },
  }
  const finish = {
    arm: () => finishArm(model, config),
    gripper: () => {
      model.follow = model.joints.map((j) => {
        const part = Object.keys(config.follow).find((k) => j.name.includes(k))
        if (!part) throw new Error(`${config.id}: joint ${j.name} follows nothing`)
        return config.follow[part]
      })
    },
    mobile: () => undefined,
  }
  finish[kind]()

  writeFileSync(join(root, 'src/robots/data', `${config.id}.json`), JSON.stringify(model) + '\n')
  console.log(
    `${config.id}: ${sourceTriangles} -> ${triangles} triangles, ${(model.geometry.bytes / 1024).toFixed(0)} kB, ` +
      `${model.joints.length} joints, ${model.links.map((l) => l.shapes.length).join('+')} shapes` +
      (model.reach ? `, flange reach ${(model.reach.radius * 1000).toFixed(1)} mm` : ''),
  )
}

function finishArm(model, config) {
  model.ready = config.ready.map(toRad)
  model.ready.forEach((v, i) => {
    const { min, max, name } = model.joints[i]
    if (v < min || v > max) throw new Error(`${config.id}: ready pose breaks the limit of ${name}`)
  })
  // Joint 1 turns about the vertical, so the reach centre is on that axis at joint 2 height.
  const height = model.links.slice(0, 3).reduce((z, l) => z + l.pos[2], 0)
  const center = [0, 0, height]
  const reachOf = (tool) => measureReach({ ...model, tool, reach: { center, radius: 9 } }, center)
  model.reach = { center, radius: reachOf(model.tool), gripperRadius: reachOf(withGripper(model.tool)) }
  model.selfPairs = selfPairs(model, config.id)
}

/** The tool point moves from the flange to between the fingers. */
const pinch = readMjcf(join(sources, robots.find((r) => r.kind === 'gripper').file), { tool: 'pinch' })
function withGripper(tool) {
  let at = pinch.tool
  for (let i = at.link; i >= 0; i = pinch.links[i].parent) {
    const l = pinch.links[i]
    at = { pos: add(l.pos, rotate(l.quat, at.pos)), quat: quatMul(l.quat, at.quat) }
  }
  return { ...tool, pos: add(tool.pos, rotate(tool.quat, at.pos)) }
}

/**
 * Links that can hit each other. Neighbours share a joint and always touch, so they are
 * left out, and so are links that the simplified shapes show as touching in almost every pose.
 */
function selfPairs(model, id) {
  let s = 4242
  const random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const poses = Array.from({ length: 300 }, () => model.joints.map(({ min, max }) => min + (max - min) * random()))
  const hits = new Map()
  const placed = (q) =>
    linkPoses(model, q).map((pose, i) =>
      model.links[i].shapes.map((piece) => piece.map((p) => add(pose.pos, rotate(pose.quat, p)))),
    )
  for (const q of [model.ready, ...poses]) {
    const world = placed(q)
    for (let a = 0; a < world.length; a++) {
      for (let b = a + 1; b < world.length; b++) {
        if (model.links[b].parent === a || world[a].length === 0 || world[b].length === 0) continue
        const key = `${a},${b}`
        const hit = world[a].some((p) => world[b].some((r) => gap(p, r, 1e-9) < 1e-9))
        hits.set(key, (hits.get(key) ?? 0) + (hit ? 1 : 0))
        if (hit && q === model.ready) throw new Error(`${id}: ${key} touch in the ready pose`)
      }
    }
  }
  const all = [...hits].map(([key, n]) => ({ pair: key.split(',').map(Number), rate: n / (poses.length + 1) }))
  const dropped = all.filter((p) => p.rate > 0.9)
  console.log(`  ${id} pairs:`, all.map((p) => `${p.pair.join('-')} ${(p.rate * 100).toFixed(0)}%`).join(', '))
  if (dropped.length) console.log(`  ${id}: always touching, not checked: ${dropped.map((p) => p.pair.join('-'))}`)
  return all.filter((p) => p.rate <= 0.9).map((p) => p.pair)
}

mkdirSync(join(root, 'public/robots'), { recursive: true })
mkdirSync(join(root, 'src/robots/data'), { recursive: true })
const only = process.argv.slice(2)
for (const config of robots) if (only.length === 0 || only.includes(config.id)) await convert(config)
