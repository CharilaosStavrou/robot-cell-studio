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
import { availableParallelism } from 'node:os'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import { gap } from '../src/collision/gjk.ts'
import { linkPoses } from '../src/kinematics/fk.ts'
import { measureReach } from '../src/kinematics/ik.ts'
import { add, clamp, cross, norm, quatConj, quatFromMatrix, quatMul, rotate, scale, sub, toRad } from '../src/kinematics/math.ts'
import { readMjcf } from './lib/mjcf.mjs'
import {
  convexPieces, dropPieces, fillEngravings, joinMeshes, outlineOf, pressLetters, restingPlane, simplify, simplifyLoose, trimLetters, visibleOnly, withCreaseNormals,
} from './lib/mesh.mjs'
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
  const letters = [...Object.values(lettering), ...Object.values(inlay), ...(config.hide ?? [])].flat()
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
  const shells = config.detail ? await shellsOf(config, source, letters) : null
  for (const [i, link] of source.links.entries()) {
    const node = doc.createNode(`link_${link.name}`).setTranslation(link.pos).setRotation(link.quat)
    nodes.push(node)
    ;(link.parent < 0 ? top : nodes[link.parent]).addChild(node)

    const mesh = doc.createMesh(`visual_${link.name}`)
    const solid = []
    const add3d = (m, name) => {
      const corner = (i) => [...m.positions.subarray(3 * i, 3 * i + 3)]
      for (let t = 0; t < m.index.length; t += 3) solid.push([0, 1, 2].map((k) => corner(m.index[t + k])))
      const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
      const piece = doc
        .createPrimitive()
        .setIndices(accessor('SCALAR', m.index))
        .setAttribute('POSITION', accessor('VEC3', m.positions))
        .setMaterial(material(name))
      // Without them the app works them out (src/robots/normals.ts). That saves two thirds of the file.
      if (m.normals) piece.setAttribute('NORMAL', accessor('VEC3', m.normals))
      mesh.addPrimitive(piece)
      triangles += m.index.length / 3
    }
    const own = source.geoms.filter((g) => g.link === i && !letters.includes(g.mesh))
    if (shells && own.length) {
      const { shell, count } = shells[i]
      sourceTriangles += count
      for (const [name, m] of shell) add3d(m, name)
    }
    for (const geom of config.detail ? [] : own) {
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
      for (let v = 0; v < m.positions.length; v += 3) {
        const p = add(geom.pos, rotate(geom.quat, [m.positions[v], m.positions[v + 1], m.positions[v + 2]]))
        const n = rotate(geom.quat, [m.normals[v], m.normals[v + 1], m.normals[v + 2]])
        m.positions.set(p, v)
        m.normals.set(n, v)
      }
      add3d(m, geom.material)
    }
    if (solid.length === 0) {
      shapes.push([])
      continue
    }
    // A separate child node, so mesh compression never touches the joint frames.
    node.addChild(doc.createNode(`visual_${link.name}`).setMesh(mesh))
    shapes.push(shells ? shells[i].shapes : convexPieces(solid))
  }

  await MeshoptEncoder.ready
  await doc.transform(dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, ...(config.detail ? { level: 'high', quantizePosition: 14, quantizeNormal: 8 } : { level: 'medium', quantizePosition: 16, quantizeNormal: 10 }) }))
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
    humanoid: () => finishHumanoid(model, config, source),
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

const read = (config) => readMjcf(join(sources, config.file), config)
/** The shells of all links, worked out side by side, the largest first. */
function shellsOf(config, source, letters) {
  const jobs = source.links
    .map((_, i) => source.geoms.filter((g) => g.link === i && !letters.includes(g.mesh)))
    .flatMap((geoms, link) => (geoms.length ? [{ link, geoms, size: geoms.reduce((sum, g) => sum + statSync(source.meshes[g.mesh].file).size, 0) }] : []))
    .sort((a, b) => b.size - a.size)
  const out = []
  const run = () =>
    new Promise((done, fail) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { id: config.id } })
      const next = () => {
        const job = jobs.shift()
        if (job) return worker.postMessage(job)
        void worker.terminate().then(done)
      }
      worker.on('error', fail)
      worker.on('message', (m) => {
        if (m) out[m.link] = m
        next()
      })
    })
  return Promise.all(Array.from({ length: availableParallelism() }, run)).then(() => out)
}

/** The meshes of one link, joined by material, without what nobody can see. */
async function shellOf(source, geoms, { first, second, least, finer = {} }) {
  const error = finer[source.links[geoms[0].link].name] ?? second
  let count = 0
  const parts = []
  for (const g of geoms) {
    const whole = source.meshes[g.mesh].load()
    count += whole.index.length / 3
    const { positions, index } = await simplifyLoose(whole, first)
    parts.push({ positions: placed(positions, g), index })
  }
  const shown = visibleOnly(parts, { least })
  const shell = new Map()
  for (const name of new Set(geoms.map((g) => g.material))) {
    const joined = joinMeshes(shown.filter((_, i) => geoms[i].material === name))
    shell.set(name, used(await simplifyLoose(joined, error)))
  }
  const corners = [...shell.values()].flatMap(({ positions, index }) =>
    Array.from({ length: index.length / 3 }, (_, t) => [0, 1, 2].map((k) => [...positions.subarray(3 * index[3 * t + k], 3 * index[3 * t + k] + 3)])),
  )
  // More pieces than for an arm, because arms, legs and body move close past each other.
  return { shell, count, shapes: convexPieces(corners, { most: 8, gain: 0.03 }) }
}
/** Only the points that triangles still use. */
function used({ positions, index }) {
  const at = new Map()
  const kept = []
  const next = index.map((v) => {
    if (!at.has(v)) at.set(v, kept.push([...positions.subarray(3 * v, 3 * v + 3)]) - 1)
    return at.get(v)
  })
  return { positions: new Float32Array(kept.flat()), index: next }
}
function placed(positions, { pos, quat }) {
  const out = new Float32Array(positions.length)
  for (let v = 0; v < out.length; v += 3) out.set(add(pos, rotate(quat, [positions[v], positions[v + 1], positions[v + 2]])), v)
  return out
}

/** Every point of the source meshes of some links, in the frame of the first of them. */
function pointsOf(source, links, q) {
  const poses = linkPoses(source, q)
  const home = poses[links[0]]
  return source.geoms.filter((g) => links.includes(g.link)).flatMap((g) => {
    const { positions } = source.meshes[g.mesh].load()
    const at = poses[g.link]
    return Array.from({ length: positions.length / 3 }, (_, i) => {
      const inLink = add(g.pos, rotate(g.quat, [...positions.subarray(3 * i, 3 * i + 3)]))
      return rotate(quatConj(home.quat), sub(add(at.pos, rotate(at.quat, inLink)), home.pos))
    })
  })
}

/** Joints, planes and pairs that only a robot with two legs and two arms has. */
function finishHumanoid(model, config, source) {
  const { links, joints } = model
  const indexOf = (name) => {
    const i = links.findIndex((l) => l.name === name)
    if (i < 0) throw new Error(`${config.id}: no link "${name}"`)
    return i
  }
  /** Links from the pelvis to a link, and the joints on the way. */
  const chain = (i) => (i < 0 ? [] : [...chain(links[i].parent), i])
  const jointsOf = (list) => list.flatMap((i) => links[i].joint ?? [])
  const [feet, hands] = [config.soles, config.palms].map((list) => list.map((p) => indexOf(p.link)))
  const trunk = chain(hands[0]).filter((i) => chain(hands[1]).includes(i))
  const waist = jointsOf(trunk)
  const legs = feet.map((i) => jointsOf(chain(i)))
  const arms = hands.map((i) => jointsOf(chain(i)).filter((j) => !waist.includes(j)))
  const under = (i, top) => chain(i).includes(top)
  const fingers = hands.map((hand) => jointsOf(links.flatMap((_, i) => (i !== hand && under(i, hand) ? [i] : []))))
  const used = new Set([waist, legs, arms, fingers].flat(2))
  model.groups = { waist, legs, arms, fingers, neck: joints.flatMap((_, j) => (used.has(j) ? [] : [j])) }
  model.torso = trunk.at(-1)
  const key = source.keys[config.key]
  if (key?.length !== joints.length) throw new Error(`${config.id}: no pose "${config.key}"`)
  // The source rounds its poses, so an angle can be a hair past its limit there.
  model.ready = key.map((v, j) => (Math.abs(v - clamp(v, joints[j].min, joints[j].max)) < 0.005 ? clamp(v, joints[j].min, joints[j].max) : v))
  const hold = joints.map((j) => toRad(config.hold?.[j.name] ?? 0))
  if (config.hold) model.hold = fingers.map((list) => list.map((j) => hold[j]))
  for (const q of [model.ready, hold]) {
    q.forEach((v, j) => {
      if (v < joints[j].min - 1e-9 || v > joints[j].max + 1e-9) throw new Error(`${config.id}: a pose breaks the limit of ${joints[j].name}`)
    })
  }

  /** A frame on the plane a part rests on: Z out of the part, X ahead. */
  const frameOn = ({ link, toward, ahead }, points) => {
    const { normal: z, at: pos, near, area } = restingPlane(points, toward)
    const y = unit(cross(z, ahead))
    const x = cross(y, z)
    return { frame: { link: indexOf(link), pos, quat: quatFromMatrix(x, y, z) }, near, area }
  }
  model.palms = config.palms.map((p, side) => {
    const hand = hands[side]
    const all = [hand, ...links.flatMap((_, i) => (i !== hand && under(i, hand) ? [i] : []))]
    const { frame, area } = frameOn(p, pointsOf(source, all, hold))
    console.log(`  ${config.id} ${p.link}: rests on ${(area * 1e4).toFixed(0)} cm², at ${frame.pos.map((v) => (v * 1000).toFixed(1))} mm`)
    return frame
  })
  model.soles = config.soles.map((s) => {
    const { frame, near, area } = frameOn(s, pointsOf(source, [indexOf(s.link)], hold))
    // The sole looks up, so that it lies in the floor like any other thing on it. X stays ahead.
    const up = quatMul(frame.quat, [1, 0, 0, 0])
    const flat = near.map((p) => rotate(quatConj(up), sub(p, frame.pos))).map(([x, y]) => [x, y])
    const outline = outlineOf(flat).map((p) => p.map((v) => Math.round(v * 1e5) / 1e5))
    console.log(`  ${config.id} ${s.link}: sole ${(area * 1e4).toFixed(0)} cm², ${outline.length} corners`)
    return { ...frame, quat: up, outline }
  })
  model.selfPairs = bodyPairs(model, chain)
}
/** Metres kept between two parts of the body, as for the arms. */
const SELF_MARGIN = 0.005
/**
 * Which links to check against each other. Links one or two joints apart are left out: they sit
 * inside the same shoulder, hip or wrist, and the joint limits keep them apart. So are links whose
 * joints all turn about one point, such as pelvis and thigh: the exact meshes never touch there.
 * Farther ones are checked, except single pieces that are always close, such as the top of the
 * arm and the chest.
 */
function bodyPairs(model, chain) {
  const { links, ready } = model
  const poses = linkPoses(model, ready)
  const world = links.map((l, i) => l.shapes.map((piece) => piece.map((p) => add(poses[i].pos, rotate(poses[i].quat, p)))))
  const near = (a, b) => {
    const [up, down] = [chain(a), chain(b)]
    const turning = [...up.filter((i) => !down.includes(i)), ...down.filter((i) => !up.includes(i))].filter((i) => links[i].joint !== null)
    // A joint in the same place as the one before it is another axis of the same joint.
    const places = turning.filter((i, n) => n === 0 || norm(links[i].pos) > 1e-6)
    return turning.length < 3 || places.length < 2
  }
  const pairs = []
  for (let a = 0; a < links.length; a++) {
    for (let b = a + 1; b < links.length; b++) {
      if (!world[a].length || !world[b].length || near(a, b)) continue
      const all = world[a].flatMap((_, i) => world[b].map((_, j) => [i, j]))
      const free = all.filter(([i, j]) => gap(world[a][i], world[b][j], SELF_MARGIN) >= SELF_MARGIN)
      if (free.length < all.length) console.log(`  ${links[a].name} and ${links[b].name}: ${free.length} of ${all.length} pairs of pieces checked`)
      if (free.length) pairs.push(free.length < all.length ? [a, b, free] : [a, b])
    }
  }
  return pairs
}
const unit = (v) => scale(v, 1 / norm(v))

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

if (isMainThread) {
  mkdirSync(join(root, 'public/robots'), { recursive: true })
  mkdirSync(join(root, 'src/robots/data'), { recursive: true })
  const only = process.argv.slice(2)
  for (const config of robots) if (only.length === 0 || only.includes(config.id)) await convert(config)
} else {
  const config = robots.find((r) => r.id === workerData.id)
  const source = read(config)
  parentPort.on('message', async ({ link, geoms }) => parentPort.postMessage({ link, ...(await shellOf(source, geoms, config.detail)) }))
  parentPort.postMessage(null)
}
