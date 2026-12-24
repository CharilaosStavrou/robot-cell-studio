import { readFileSync } from 'node:fs'
import { dirname, join, basename, extname } from 'node:path'
import { XMLParser } from 'fast-xml-parser'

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
 * Reads the parts of MJCF that describe a serial arm: bodies, hinge joints, visual
 * mesh geoms, materials, sites and default classes. Anything it does not understand
 * that would change the kinematics is an error, never a guess.
 */
export function readMjcf(file, { tool }) {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', preserveOrder: true })
  const root = parser.parse(readFileSync(file, 'utf8')).map(toNode).find((n) => n.tag === 'mujoco')
  const all = (tag) => root.children.filter((n) => n.tag === tag)

  const compiler = Object.assign({}, ...all('compiler').map((c) => c.attrs))
  if (compiler.angle !== 'radian') throw new Error(`${file}: only angle="radian" is supported`)
  const meshDir = join(dirname(file), compiler.meshdir ?? '')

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

  const materials = {}
  const meshes = {}
  for (const asset of all('asset')) {
    for (const n of asset.children) {
      const a = resolve(n)
      if (n.tag === 'material') materials[a.name] = nums(a.rgba ?? '1 1 1 1')
      if (n.tag === 'mesh') {
        meshes[a.name ?? basename(a.file, extname(a.file))] = {
          file: join(meshDir, a.file),
          scale: a.scale ? nums(a.scale) : [1, 1, 1],
        }
      }
    }
  }

  const frame = (a, what) => {
    for (const k of ['euler', 'axisangle', 'xyaxes', 'zaxis']) {
      if (a[k]) throw new Error(`${file}: ${k} on ${what} is not supported`)
    }
    return { pos: a.pos ? nums(a.pos) : [0, 0, 0], quat: a.quat ? wxyzToXyzw(nums(a.quat)) : [0, 0, 0, 1] }
  }

  const links = []
  const joints = []
  const geoms = []
  let toolFrame = null
  const visit = (body, parent, childClass) => {
    const cls = body.attrs.childclass ?? childClass
    const index = links.length
    const link = { name: body.attrs.name, parent, ...frame(body.attrs, body.attrs.name), joint: null }
    links.push(link)
    for (const n of body.children) {
      const a = resolve(n, cls)
      if (n.tag === 'joint' || n.tag === 'freejoint') {
        if (link.joint !== null) throw new Error(`${link.name}: more than one joint`)
        if ((a.type ?? 'hinge') !== 'hinge' || n.tag === 'freejoint') throw new Error(`${link.name}: not a hinge`)
        if (a.pos && nums(a.pos).some((v) => v !== 0)) throw new Error(`${link.name}: offset joint`)
        if (!a.range) throw new Error(`${a.name}: no joint limits in the source`)
        const axis = nums(a.axis ?? '0 0 1')
        const len = Math.hypot(...axis)
        const [min, max] = nums(a.range)
        link.joint = joints.length
        joints.push({ name: a.name, axis: axis.map((v) => v / len), min, max })
      }
      if (n.tag === 'geom' && a.type === 'mesh' && a.contype === '0') {
        geoms.push({ link: index, mesh: a.mesh, material: a.material, ...frame(a, a.mesh) })
      }
      if (n.tag === 'site' && a.name === tool) toolFrame = { link: index, ...frame(a, a.name) }
    }
    for (const n of body.children) if (n.tag === 'body') visit(n, index, cls)
  }
  for (const n of all('worldbody').flatMap((w) => w.children)) if (n.tag === 'body') visit(n, -1)
  if (!toolFrame) throw new Error(`${file}: site "${tool}" not found`)
  return { links, joints, geoms, tool: toolFrame, materials, meshes }
}
