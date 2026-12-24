import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { add, quatFromAxisAngle, quatMul, rotate } from '../../src/kinematics/math.ts'
import { cylinder, readDae, readStl } from './mesh.mjs'

const nums = (s) => s.trim().split(/\s+/).map(Number)
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])

const origin = (o) => {
  const [r, p, y] = nums(o?.rpy ?? '0 0 0')
  const quat = quatMul(
    quatMul(quatFromAxisAngle([0, 0, 1], y), quatFromAxisAngle([0, 1, 0], p)),
    quatFromAxisAngle([1, 0, 0], r),
  )
  return { pos: nums(o?.xyz ?? '0 0 0'), quat }
}
const compose = (a, b) => ({ pos: add(a.pos, rotate(a.quat, b.pos)), quat: quatMul(a.quat, b.quat) })

/**
 * Reads a plain URDF (xacro already expanded) into the same form as readMjcf. Fixed links
 * without a shape are frames only: they are folded into the link that carries them.
 */
export function readUrdf(file, { tool, colors = {} }) {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })
  const robot = parser.parse(readFileSync(file, 'utf8')).robot
  const byName = new Map(list(robot.link).map((l) => [l.name, l]))
  const children = new Map()
  for (const j of list(robot.joint)) {
    if (!byName.has(j.parent.link) || !byName.has(j.child.link)) throw new Error(`${j.name}: unknown link`)
    children.set(j.parent.link, [...(children.get(j.parent.link) ?? []), j])
  }
  const isChild = new Set(list(robot.joint).map((j) => j.child.link))
  const roots = [...byName.keys()].filter((n) => !isChild.has(n))
  if (roots.length !== 1) throw new Error(`${file}: expected one root link, found ${roots}`)

  const links = []
  const joints = []
  const geoms = []
  const materials = {}
  const meshes = {}
  let toolFrame = null

  const addVisual = (visual, link) => {
    const at = origin(visual.origin)
    const { mesh, cylinder: tube, box, sphere } = visual.geometry
    const name = visual.material?.name || basename(file, extname(file))
    const rgba = visual.material?.color?.rgba
    if (rgba) materials[name] = nums(rgba)
    if (box || sphere) throw new Error(`${file}: this visual shape is not supported`)
    if (tube) {
      const key = `cylinder_${tube.radius}_${tube.length}`
      meshes[key] = { load: () => cylinder(Number(tube.radius), Number(tube.length)) }
      geoms.push({ link, mesh: key, material: name, ...at })
      return
    }
    const scale = mesh.scale ? nums(mesh.scale) : [1, 1, 1]
    const key = basename(mesh.filename, extname(mesh.filename))
    if (/\.stl$/i.test(mesh.filename)) {
      meshes[key] = { load: () => readStl(mesh.filename, scale) }
      geoms.push({ link, mesh: key, material: name, ...at })
    } else if (/\.dae$/i.test(mesh.filename)) {
      // A DAE brings its own materials, one part for each.
      for (const [part, load] of Object.entries(readDae(mesh.filename, scale))) {
        const id = part.replace(/-material$/, '')
        if (!colors[id]) throw new Error(`${file}: no colour given for "${id}"`)
        materials[id] = colors[id]
        meshes[`${key}/${id}`] = { load }
        geoms.push({ link, mesh: `${key}/${id}`, material: id, ...at })
      }
    } else throw new Error(`${file}: unknown mesh type ${mesh.filename}`)
  }

  const visit = (name, parent, at, joint) => {
    const spec = byName.get(name)
    const visuals = list(spec.visual)
    const frameOnly = visuals.length === 0 && joint === null
    let index = parent
    let here = at
    if (!frameOnly) {
      index = links.length
      links.push({ name, parent, pos: at.pos, quat: at.quat, joint })
      here = { pos: [0, 0, 0], quat: [0, 0, 0, 1] }
      visuals.forEach((v) => addVisual(v, index))
    }
    if (name === tool) toolFrame = { link: index, ...here }
    for (const j of children.get(name) ?? []) {
      const next = compose(here, origin(j.origin))
      if (j.type === 'fixed') {
        visit(j.child.link, index, next, null)
        continue
      }
      if (j.type !== 'revolute' && j.type !== 'continuous') throw new Error(`${j.name}: ${j.type} joint`)
      if (j.mimic) throw new Error(`${j.name}: mimic joint`)
      const axis = nums(j.axis?.xyz ?? '1 0 0')
      const length = Math.hypot(...axis)
      const free = j.type === 'continuous'
      joints.push({
        name: j.name,
        axis: axis.map((v) => v / length),
        min: free ? null : Number(j.limit.lower),
        max: free ? null : Number(j.limit.upper),
      })
      visit(j.child.link, index, next, joints.length - 1)
    }
  }
  visit(roots[0], -1, { pos: [0, 0, 0], quat: [0, 0, 0, 1] }, null)
  if (tool && !toolFrame) throw new Error(`${file}: frame "${tool}" not found`)
  return { links, joints, geoms, tool: toolFrame, materials, meshes }
}
