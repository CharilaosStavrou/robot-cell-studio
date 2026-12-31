/**
 * The generic vacuum gripper: a frame of profiles with cups under it and a block for the valves in
 * the middle. Drawn for this app, after no product. Its frame is that of the flange, with Z away
 * from the arm. Loaded only when an arm carries it.
 */
import { CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, TubeGeometry, Vector2, Vector3 } from 'three'
import type { BufferGeometry, Material } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { VACUUM } from '../robots/models.ts'
import { m } from './ItemShapes.tsx'
import type { HandRig } from './hand.ts'
import { tintMesh } from './tint.ts'

const { half, height, hub, plate, cups, cup, near, far } = VACUUM
const RAIL = 0.026
const DEEP = cups - plate - 0.012

const box = (x: number, y: number, z0: number, z1: number, w: number, d: number, r = 0.003) =>
  new RoundedBoxGeometry(w, d, z1 - z0, 2, r).translate(x, y, (z0 + z1) / 2)
/** A round piece along Z. */
const round = (x: number, y: number, z0: number, z1: number, radius: number, top = radius, sides = 28) =>
  new CylinderGeometry(top, radius, z1 - z0, sides).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2)

/** Four cups in the middle, four at the corners, and two on each side in between. */
const SPOTS: [number, number][] = [
  ...[-near, near].flatMap((x) => [-near, near].map((y): [number, number] => [x, y])),
  ...[-far, far].flatMap((x) => [-far, -far / 3, far / 3, far].map((y): [number, number] => [x, y])),
  ...[-far / 3, far / 3].flatMap((x) => [-far, far].map((y): [number, number] => [x, y])),
]

function pieces(): [Material, BufferGeometry[]][] {
  const [z0, z1] = [plate + 0.006, plate + 0.006 + DEEP]
  // One bellows of soft rubber, turned on a lathe: stem, fold and lip.
  const lip = new LatheGeometry([[0.0045, 0], [0.0075, 0.002], [0.0115, 0.007], [0.0085, 0.012], [0.0125, 0.02], [cup, height - cups - 0.002], [cup - 0.001, height - cups], [0.004, height - cups - 0.006]].map(([r, z]) => new Vector2(r, z)), 24).rotateX(Math.PI / 2)
  const hoses = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => {
    const way = [[0.05, 0.03, z0 + 0.008], [0.085, 0.07, z0 - 0.012], [0.12, 0.125, z0 - 0.01], [far, far, z0 + 0.003]].map(([x, y, z]) => new Vector3(a * x, b * y, z))
    return new TubeGeometry(new CatmullRomCurve3(way), 24, 0.0035, 8)
  })
  return [
    [m.alu, [
      ...[-far, far].map((y) => box(0, y, z0, z1, 2 * half, RAIL)),
      ...[-far, far].map((x) => box(x, 0, z0, z1, RAIL, 2 * far - RAIL)),
      box(0, 0, z0 + 0.003, z1 - 0.003, 2 * far - RAIL, RAIL),
      round(0, 0, 0, 0.012, hub),
    ]],
    [m.cabinet, [box(0, 0, 0.02, cups - 0.004, 0.13, 0.1, 0.01)]],
    [m.cabinetDark, [round(0, 0, 0.01, 0.024, hub * 0.8), box(0, 0.0505, 0.034, 0.052, 0.07, 0.003, 0.001), ...SPOTS.map(([x, y]) => round(x, y, z1 - 0.002, cups + 0.002, 0.007, 0.007, 12))]],
    [m.rubber, [...SPOTS.map(([x, y]) => lip.clone().translate(x, y, cups)), ...hoses]],
  ]
}

const lamps = [new MeshStandardMaterial({ color: '#8b9299', roughness: 0.4 }), new MeshStandardMaterial({ color: '#2f9e62', emissive: '#2f9e62', emissiveIntensity: 0.9, roughness: 0.4 })]
let shapes: [Material, BufferGeometry][] | null = null

export function vacuumRig(): HandRig {
  shapes ??= pieces().map(([mat, list]) => [mat, mergeGeometries(list.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g
    flat.deleteAttribute('uv')
    return flat
  }))!])
  const base = new Group()
  for (const [mat, geometry] of shapes) {
    const mesh = new Mesh(geometry, mat)
    mesh.castShadow = mesh.receiveShadow = true
    base.add(mesh)
  }
  // A lamp on the block shows when there is suction.
  const lamp = new Mesh(box(0, -0.0505, 0.038, 0.048, 0.05, 0.004, 0.0015), lamps[0])
  base.add(lamp)
  return {
    base,
    grip: (on) => void (lamp.material = lamps[on > 0.5 ? 1 : 0]),
    mark: (bad) => base.children.forEach((o) => o !== lamp && tintMesh(o as Mesh, bad)),
  }
}
