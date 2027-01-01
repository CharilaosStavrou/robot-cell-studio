/**
 * The things a cell is made of. Everything here uses the cell frame: metres, X and Y on
 * the floor, Z up. `turn` is in degrees, counter-clockwise seen from above.
 */
import { toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'

export type Kind = 'table' | 'conveyor' | 'pallet' | 'box' | 'fence' | 'cnc' | 'mir' | 'apollo' | 'g1' | 'battery'

export interface Item {
  id: string
  kind: Kind
  /** Centre of the footprint, and the height it stands at. */
  x: number
  y: number
  z: number
  turn: number
  /** Width, depth and height. */
  size: Vec3
  /** Parts only: kilograms, and what it is made to look like. */
  weight?: number
  make?: Make
  /** Humanoids only: walking speed in metres per second, when it is not the usual one. */
  pace?: number
  /** Only while production runs: how far the door of a machine is open, from 0 to 1. Without it there is no door in the way. */
  door?: number
  /** Only while production runs: the tunnel where a belt comes into the cell or leaves it. */
  hood?: Hood
  /** Only while production runs: a part before and after the machine. */
  stage?: 'raw' | 'finished'
}
export interface Hood {
  end: 'in' | 'out'
  /** Height above the belt. */
  height: number
}

/** Ready-made parts. A part with another size or weight than its preset counts as custom. */
export type Make = 'carton' | 'large' | 'metal' | 'crate'
export const presets: Record<Make, { label: string; size: Vec3; weight: number }> = {
  carton: { label: 'Small carton', size: [0.2, 0.08, 0.12], weight: 0.5 },
  /** For two hands, or for a vacuum gripper. */
  large: { label: 'Large carton', size: [0.4, 0.3, 0.25], weight: 3 },
  /** Solid steel of this size weighs 4.5 kg at 7850 kg per cubic metre. */
  metal: { label: 'Metal part', size: [0.12, 0.08, 0.06], weight: 4.5 },
  crate: { label: 'Full crate', size: [0.4, 0.3, 0.22], weight: 12 },
}
export const makes = Object.keys(presets) as Make[]
export const WEIGHT_RANGE = [0.01, 1000] as const

export const weightOf = (part: Pick<Item, 'weight'>) => part.weight ?? presets.carton.weight
/** The preset a part still agrees with, or null when it was changed. */
export function presetOf(part: Pick<Item, 'size' | 'weight' | 'make'>): Make | null {
  const make = part.make ?? 'carton'
  const { size, weight } = presets[make]
  const same = Math.abs(weightOf(part) - weight) < 1e-6 && size.every((v, k) => Math.abs(v - part.size[k]) < 1e-6)
  return same ? make : null
}

/** A solid block in the frame of its item: centre and half sizes. */
export interface Block {
  at: Vec3
  half: Vec3
}
/** A flat place something can stand on. */
interface Surface {
  z: number
  at: [number, number]
  half: [number, number]
}

interface KindSpec {
  label: string
  /** For the palette, where there is little room. */
  short?: string
  hint: string
  size: Vec3
  /** Smallest and largest size, or null when the size is fixed. */
  range: [Vec3, Vec3] | null
  /** Only small things may stand on something else. */
  stacks: boolean
}

export const kinds: Record<Kind, KindSpec> = {
  table: { label: 'Table', hint: 'A bench for parts', size: [1.2, 0.7, 0.75], range: [[0.4, 0.4, 0.3], [3, 1.6, 1.3]], stacks: false },
  conveyor: { label: 'Conveyor', hint: 'A belt that brings parts', size: [2.4, 0.5, 0.75], range: [[0.8, 0.25, 0.4], [8, 1.2, 1.3]], stacks: false },
  box: { label: 'Box', hint: 'A part to pick up', size: presets.carton.size, range: [[0.03, 0.03, 0.02], [0.8, 0.8, 0.8]], stacks: true },
  pallet: { label: 'Pallet', hint: 'Euro pallet, 1200 × 800 mm', size: [1.2, 0.8, 0.144], range: null, stacks: true },
  fence: { label: 'Fence', hint: 'A panel of wire mesh', size: [1.5, 0.05, 1.8], range: [[0.3, 0.05, 0.8], [6, 0.05, 2.4]], stacks: false },
  cnc: { label: 'CNC machine', short: 'CNC', hint: 'A generic shape, no real model', size: [1.9, 1.5, 2], range: [[1.4, 1, 1.7], [3.5, 2.6, 2.8]], stacks: false },
  mir: { label: 'MiR250', hint: 'Mobile robot by MiR', size: [0.8, 0.58, 0.303], range: null, stacks: false },
  // The size is that of the 3D model while it stands with hanging arms. It looks along X.
  apollo: { label: 'Apollo', hint: 'Humanoid by Apptronik', size: [0.44, 0.82, 1.79], range: null, stacks: false },
  g1: { label: 'G1 EDU', short: 'G1', hint: 'Humanoid by Unitree', size: [0.24, 0.55, 1.31], range: null, stacks: false },
  battery: { label: 'Battery station', short: 'Battery', hint: 'Where a humanoid swaps or charges its battery in production', size: [0.6, 0.45, 1.05], range: null, stacks: false },
}
export const kindIds = Object.keys(kinds) as Kind[]

export const isHumanoid = (kind: Kind): kind is 'apollo' | 'g1' => kind === 'apollo' || kind === 'g1'
export const HUMANOIDS = ['apollo', 'g1'] as const
/** The humanoid of a cell. There is one at most. */
export const humanoidOf = (items: readonly Item[]) => items.find((i) => isHumanoid(i.kind)) as (Item & { kind: 'apollo' | 'g1' }) | undefined

/** A cell has one of these at most: mobile robot, humanoid, battery station. */
export const isSole = (kind: Kind) => kind === 'mir' || kind === 'battery' || isHumanoid(kind)
/** So they need no number. */
export const itemName = (item: Pick<Item, 'id' | 'kind'>) =>
  isSole(item.kind) ? kinds[item.kind].label : `${kinds[item.kind].label} ${item.id.split('-').at(-1)}`

export function nextId(kind: Kind, items: readonly Item[]): string {
  const used = new Set(items.map((i) => i.id))
  let n = 1
  while (used.has(`${kind}-${n}`)) n++
  return `${kind}-${n}`
}

export function newItem(kind: Kind, items: readonly Item[], x: number, y: number): Item {
  const item: Item = { id: nextId(kind, items), kind, x, y, z: 0, turn: 0, size: [...kinds[kind].size] }
  return kind === 'box' ? { ...item, weight: presets.carton.weight, make: 'carton' } : item
}

/** Shared with the 3D drawing, so what you see is what gets checked. */
export const CNC = { plinth: 0.42, wall: 0.08, column: 0.36, roof: 0.24, back: 0.3, spindle: 0.14, drop: 0.22 }
export const TABLE = { top: 0.04, leg: 0.06 }
export const BELT = { deep: 0.12, leg: 0.05 }
export const HOOD = { length: 0.3, wall: 0.012 }
export const DOOR = 0.04

const block = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Block => ({
  at: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  half: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2],
})

/** The solid parts of an item. Gaps that matter stay open: under a table, inside a machine. */
export function blocks({ kind, size: [w, d, h], door, hood }: Pick<Item, 'kind' | 'size' | 'door' | 'hood'>): Block[] {
  const [x, y] = [w / 2, d / 2]
  if (kind === 'table') {
    const l = TABLE.leg
    const legs = [-1, 1].flatMap((sx) =>
      [-1, 1].map((sy) => {
        const [cx, cy] = [sx * (x - l / 2), sy * (y - l / 2)]
        return block(cx - l / 2, cx + l / 2, cy - l / 2, cy + l / 2, 0, h - TABLE.top)
      }),
    )
    return [block(-x, x, -y, y, h - TABLE.top, h), ...legs]
  }
  if (kind === 'conveyor') {
    const at = conveyorLegs(w)
    return [
      block(-x, x, -y, y, h - BELT.deep, h),
      ...at.map((cx) => block(cx - BELT.leg / 2, cx + BELT.leg / 2, -y, y, 0, h - BELT.deep)),
      ...(hood ? hoodBlocks(hood, x, y, h) : []),
    ]
  }
  if (kind === 'cnc') {
    const { wall, column, roof, back } = CNC
    const p = CNC.plinth * h
    const s = CNC.spindle / 2
    return [
      block(-x, x, -y, y, 0, p),
      block(-x, x, y - back, y, p, h - roof),
      block(-x, -x + wall, -y, y - back, p, h - roof),
      block(x - column, x, -y, y - back, p, h - roof),
      block(-x, x, -y, y, h - roof, h),
      { at: [(wall - column) / 2, -back / 2, h - roof - CNC.drop / 2], half: [s, s, CNC.drop / 2] },
      // The door slides into the column on the right.
      ...(door !== undefined && door < 1 ? [block(-x + wall + door * (w - wall - column), x - column, -y, -y + DOOR, p, h - roof)] : []),
    ]
  }
  return [block(-x, x, -y, y, 0, h)]
}

function hoodBlocks({ end, height }: Hood, x: number, y: number, h: number): Block[] {
  const [x0, x1] = end === 'in' ? [-x, -x + HOOD.length] : [x - HOOD.length, x]
  const t = HOOD.wall
  return [block(x0, x1, -y, -y + t, h, h + height), block(x0, x1, y - t, y, h, h + height), block(x0, x1, -y, y, h + height - t, h + height)]
}

/** Where the legs of a conveyor stand along its length. */
export function conveyorLegs(w: number): number[] {
  const count = Math.max(2, Math.round(w / 1.4) + 1)
  const span = w - 0.3
  return Array.from({ length: count }, (_, i) => -span / 2 + (span * i) / (count - 1))
}

export function surfaces({ kind, size: [w, d, h] }: Pick<Item, 'kind' | 'size'>): Surface[] {
  if (kind === 'fence' || kind === 'battery' || isHumanoid(kind)) return []
  if (kind !== 'cnc') return [{ z: h, at: [0, 0], half: [w / 2, d / 2] }]
  // Inside the machine, behind the door.
  const { wall, column, back } = CNC
  return [
    {
      z: CNC.plinth * h,
      at: [(wall - column) / 2, -back / 2],
      half: [(w - wall - column) / 2, (d - back) / 2],
    },
  ]
}

/** Item frame to cell frame, on the floor plan. */
export function toCell(item: Pick<Item, 'x' | 'y' | 'turn'>, x: number, y: number): [number, number] {
  const a = toRad(item.turn)
  return [item.x + x * Math.cos(a) - y * Math.sin(a), item.y + x * Math.sin(a) + y * Math.cos(a)]
}
export function toItem(item: Pick<Item, 'x' | 'y' | 'turn'>, x: number, y: number): [number, number] {
  const a = -toRad(item.turn)
  const [dx, dy] = [x - item.x, y - item.y]
  return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]
}

/** Half sizes of the box around a turned footprint, along the axes of the cell. */
export function halfExtent(turn: number, w: number, d: number): [number, number] {
  const [c, s] = [Math.abs(Math.cos(toRad(turn))), Math.abs(Math.sin(toRad(turn)))]
  return [(w * c + d * s) / 2, (w * s + d * c) / 2]
}
/** Degrees in (-180, 180]. */
export const wrapTurn = (deg: number) => {
  const t = ((deg % 360) + 360) % 360
  return Math.round((t > 180 ? t - 360 : t) * 100) / 100
}
