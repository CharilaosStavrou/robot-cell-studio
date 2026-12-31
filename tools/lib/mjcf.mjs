import { readFileSync } from 'node:fs'
import { dirname, join, basename, extname } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { add, quatFromAxisAngle, quatMul, rotate, sub } from '../../src/kinematics/math.ts'
import { readObj, readStl } from './mesh.mjs'

const nums = (s) => s.trim().split(/\s+/).map(Number)
const wxyzToXyzw = ([w, x, y, z]) => {
  const n = Math.hypot(w, x, y, z)
  return [x / n, y / n, z / n, w / n]
}

/** fast-xml-parser "preserveOrder" output to { tag, attrs, children }. */
const toNode = (raw) => {
  const tag = Object.keys(raw).find((k) => k !== ':@')
  return {
    tag,
    attrs: raw[':@'] ?? {},
    children: Array.isArray(raw[tag]) ? raw[tag].filter((c) => !('#text' in c)).map(toNode) : [],
  }
}

/**
 * Reads the parts of MJCF that describe a robot: bodies, hinge joints, visual mesh geoms,
 * materials, masses, sites and default classes. Anything it does not understand that would
 * change the kinematics is an error, never a guess.
 *
 * A humanoid stands on no base: its first body has a free joint. That body becomes link 0 at
 * the origin, and where the robot is belongs to the pose, not to the model.
 */
export function readMjcf(file, { tool, kind }) {
  const floats = kind === 'humanoid'
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', preserveOrder: true })
  const root = parser.parse(readFileSync(file, 'utf8')).map(toNode).find((n) => n.tag === 'mujoco')
  const all = (tag) => root.children.filter((n) => n.tag === tag)

  const compiler = Object.assign({}, ...all('compiler').map((c) => c.attrs))
  if (compiler.angle !== 'radian') throw new Error(`${file}: only angle="radian" is supported`)
  const meshDir = join(dirname(file), compiler.meshdir ?? '')
  /** Lower-case letters turn about the axes that turned before, so the rotations multiply in order. */
  const eulerOf = (angles) => {
    if (compiler.eulerseq !== 'zyx') throw new Error(`${file}: euler angles in the order "${compiler.eulerseq}" are not supported`)
    const axes = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
    return [...compiler.eulerseq].reduce((q, axis, i) => quatMul(q, quatFromAxisAngle(axes[axis], angles[i])), [0, 0, 0, 1])
  }

  // Default classes: each class inherits every element from its parent class.
  const classes = {}
  const readDefaults = (node, inherited, isRoot) => {
    const own = structuredClone(inherited)
    for (const c of node.children) if (c.tag !== 'default') own[c.tag] = { ...own[c.tag], ...c.attrs }
    classes[node.attrs.class ?? (isRoot ? 'main' : undefined)] = own
    for (const c of node.children) if (c.tag === 'default') readDefaults(c, own, false)
  }
  classes.main = {}
  for (const d of all('default')) readDefaults(d, {}, true)
  const resolve = (node, childClass) => {
    const name = node.attrs.class ?? childClass ?? 'main'
    if (!classes[name]) throw new Error(`${file}: unknown default class "${name}"`)
    return { ...classes[name][node.tag], ...node.attrs }
  }

  const materials = { default: [0.5, 0.5, 0.5, 1] } // MuJoCo's own default
  const meshes = {}
  for (const asset of all('asset')) {
    for (const n of asset.children) {
      const a = resolve(n)
      if (n.tag === 'material') materials[a.name] = nums(a.rgba ?? '1 1 1 1')
      if (n.tag === 'mesh') {
        meshes[a.name ?? basename(a.file, extname(a.file))] = {
          file: join(meshDir, a.file),
          load: () => {
            const read = /\.stl$/i.test(a.file) ? readStl : readObj
            return read(join(meshDir, a.file), a.scale ? nums(a.scale) : [1, 1, 1])
          },
        }
      }
    }
  }

  const frame = (a, what) => {
    for (const k of ['axisangle', 'xyaxes', 'zaxis']) {
      if (a[k]) throw new Error(`${file}: ${k} on ${what} is not supported`)
    }
    const quat = a.euler ? eulerOf(nums(a.euler)) : a.quat ? wxyzToXyzw(nums(a.quat)) : [0, 0, 0, 1]
    return { pos: a.pos ? nums(a.pos) : [0, 0, 0], quat }
  }
  /** What lies in a <frame> is placed by it. Returns the children of a body as if there were no frames. */
  const unframed = (children, outer = null) =>
    children.flatMap((n) => {
      if (n.tag === 'frame') {
        const own = frame(n.attrs, 'a frame')
        return unframed(n.children, outer ? within(outer, own) : own)
      }
      return outer ? [{ ...n, outer }] : [n]
    })
  const within = (outer, { pos, quat }) => ({ pos: add(outer.pos, rotate(outer.quat, pos)), quat: quatMul(outer.quat, quat) })

  const links = []
  const joints = []
  const geoms = []
  let toolFrame = null
  /** `shift` moves the origin of a link onto its hinge when the source puts the hinge elsewhere. */
  const visit = (body, parent, childClass, parentShift = [0, 0, 0]) => {
    const cls = body.attrs.childclass ?? childClass
    const index = links.length
    const link = { name: body.attrs.name, parent, ...frame(body.attrs, body.attrs.name), joint: null }
    const children = unframed(body.children)
    const free = children.some((n) => n.tag === 'freejoint' || (n.tag === 'joint' && n.attrs.type === 'free'))
    if (free !== (floats && parent < 0)) throw new Error(`${link.name}: ${free ? 'a free joint' : 'no free joint'}, which was not expected`)
    if (free) Object.assign(link, { pos: [0, 0, 0], quat: [0, 0, 0, 1] })
    const hinge = (free ? [] : children).filter((n) => n.tag === 'joint').map((n) => resolve(n, cls))[0]
    const shift = hinge?.pos ? nums(hinge.pos) : [0, 0, 0]
    link.pos = sub(add(link.pos, rotate(link.quat, shift)), parentShift)
    const own = (n, a, what) => {
      const f = n.outer ? within(n.outer, frame(a, what)) : frame(a, what)
      return { ...f, pos: sub(f.pos, shift) }
    }
    links.push(link)
    for (const n of children) {
      const a = resolve(n, cls)
      if (floats && n.tag === 'inertial') Object.assign(link, { mass: Number(a.mass), com: own(n, { pos: a.pos }, 'inertial').pos })
      if (!free && (n.tag === 'joint' || n.tag === 'freejoint')) {
        if (link.joint !== null) throw new Error(`${link.name}: more than one joint`)
        if ((a.type ?? 'hinge') !== 'hinge' || n.tag === 'freejoint') throw new Error(`${link.name}: not a hinge`)
        if (!a.range) throw new Error(`${a.name}: no joint limits in the source`)
        const axis = nums(a.axis ?? '0 0 1')
        const len = Math.hypot(...axis)
        const [min, max] = nums(a.range)
        link.joint = joints.length
        joints.push({ name: a.name, axis: axis.map((v) => v / len), min, max })
      }
      if (n.tag === 'geom' && a.type === 'mesh' && a.contype === '0') {
        // A colour without a material is known by the class that brings it.
        const material = a.material ?? (a.rgba ? n.attrs.class : 'default')
        if (!a.material && a.rgba) materials[material] = nums(a.rgba)
        geoms.push({ link: index, mesh: a.mesh, material, ...own(n, a, a.mesh) })
      }
      if (n.tag === 'site' && a.name === tool) toolFrame = { link: index, ...own(n, a, a.name) }
    }
    if (floats && !link.mass) throw new Error(`${link.name}: no mass in the source`)
    for (const n of children) if (n.tag === 'body') visit(n, index, cls, shift)
  }
  const bodies = all('worldbody').flatMap((w) => w.children).filter((n) => n.tag === 'body')
  // Apollo's file also has an empty body that only marks the origin of the world.
  for (const n of floats ? bodies.filter((b) => b.children.length) : bodies) visit(n, -1)
  if (tool && !toolFrame) throw new Error(`${file}: site "${tool}" not found`)
  /** Named poses of the source: the angles after the seven numbers of the free joint. */
  const keys = Object.fromEntries(all('keyframe').flatMap((k) => k.children).map((k) => [k.attrs.name, nums(k.attrs.qpos).slice(floats ? 7 : 0)]))
  return { links, joints, geoms, keys, ...(toolFrame && { tool: toolFrame }), materials, meshes }
}
