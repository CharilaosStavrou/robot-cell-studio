/** Ready-made cells for the start screen. */
import { usualBattery } from './battery.ts'
import { models } from '../robots/models.ts'
import type { Cell } from './file.ts'
import { kinds, presets } from './items.ts'
import type { Item } from './items.ts'
import type { Doer } from './compare.ts'
import type { LinePart } from './line.ts'

export interface Example {
  id: string
  title: string
  text: string
  /** Opens the comparison with this arm or humanoid. */
  against?: Doer
  /** Starts to play as soon as it is open. */
  plays?: boolean
  cell: Cell
}

const table: Item = { id: 'table-1', kind: 'table', x: 0.05, y: 0.72, z: 0, turn: 0, size: [...kinds.table.size] }
const conveyor: Item = { id: 'conveyor-1', kind: 'conveyor', x: 0.65, y: -1.05, z: 0, turn: 90, size: [1.6, 0.5, 0.75] }

const metal = (n: number, x: number, y: number): Item => ({
  id: `box-${n}`, kind: 'box', x, y, z: 0.75, turn: 0, size: [...presets.metal.size], weight: presets.metal.weight, make: 'metal',
})

const start = { model: 'ur10e', gripper: true, closed: false, joints: models.ur10e.ready.slice(), x: 0, y: 0, turn: 0 } as const

/** Free poses between the stations, where the arm is clear of the door of the machine. */
const wait = {
  tending: [-3.9944, -1.8502, 1.8755, -1.5961, -1.5708, -0.3219],
  line: [-3.9976, -1.8502, 1.8755, -1.5961, -1.5708, -0.3219],
}
const cnc: Item = { id: 'cnc-1', kind: 'cnc', x: 0, y: 1.3, z: 0, turn: 0, size: [...kinds.cnc.size] }
const steel = { make: 'metal', size: [...presets.metal.size] as Item['size'], weight: presets.metal.weight } as const
const carton = { make: 'carton', size: [...presets.carton.size] as Item['size'], weight: presets.carton.weight } as const
const usual = {
  belt: { speed: 0.2, interval: 60 }, machining: 45, pace: 0.5, stack: { columns: 4, rows: 3, layers: 1 },
  change: 60, trip: { count: 4, away: 60 }, battery: { ...usualBattery }, hours: 8,
}

export const examples: Example[] = [
  {
    id: 'full-line',
    title: 'A full line with a mobile robot',
    text: 'The MiR250 brings raw parts and takes the finished ones away. The UR10e loads and unloads the CNC machine. See what limits an 8-hour shift.',
    plays: true,
    cell: {
      name: 'Full line',
      robot: { ...start, joints: wait.line.slice(), turn: 90 },
      items: [
        structuredClone(cnc),
        { id: 'mir-1', kind: 'mir', x: 1, y: -4.2, z: 0, turn: 90, size: [...kinds.mir.size] },
        { id: 'fence-1', kind: 'fence', x: -1.1, y: -0.35, z: 0, turn: 90, size: [2.4, 0.05, 1.8] },
      ],
      job: { moves: [] },
      route: { points: [{ id: 'p1', x: 1, y: -0.1, stop: { kind: 'load', seconds: 5, marker: true } }, { id: 'p2', x: 1, y: -4.2 }] },
      line: { from: 'mir-1', machine: 'cnc-1', to: 'mir-1', part: structuredClone(steel) as LinePart, ...structuredClone(usual), trip: { count: 5, away: 60 } },
    },
  },
  {
    id: 'tending',
    title: 'Machine tending',
    text: 'Raw steel arrives on a conveyor. The UR10e loads a CNC machine with an automatic door, waits, and puts the finished part on a second conveyor.',
    plays: true,
    cell: {
      name: 'Machine tending',
      robot: { ...start, joints: wait.tending.slice(), turn: 90 },
      items: [
        structuredClone(cnc),
        { id: 'conveyor-1', kind: 'conveyor', x: 0.75, y: -1.1, z: 0, turn: 90, size: [2.8, 0.4, 0.75] },
        { id: 'conveyor-2', kind: 'conveyor', x: -0.75, y: -1.1, z: 0, turn: -90, size: [2.8, 0.4, 0.75] },
      ],
      job: { moves: [] },
      line: { from: 'conveyor-1', machine: 'cnc-1', to: 'conveyor-2', part: structuredClone(steel) as LinePart, ...structuredClone(usual) },
    },
  },
  {
    id: 'conveyor-pallet',
    title: 'From a conveyor onto a pallet',
    text: 'Cartons arrive every 8 seconds and a sensor stops them. The arm is a little slower, so a queue builds up while it stacks two layers on a pallet.',
    plays: true,
    cell: {
      name: 'Conveyor to pallet',
      robot: { ...start, joints: [...start.joints], turn: 180 },
      items: [
        { id: 'conveyor-1', kind: 'conveyor', x: 1.1, y: 0.75, z: 0, turn: 180, size: [2.8, 0.4, 0.75] },
        { id: 'pallet-1', kind: 'pallet', x: -0.85, y: -0.1, z: 0, turn: -90, size: [...kinds.pallet.size] },
        { id: 'fence-1', kind: 'fence', x: 0.5, y: 1.25, z: 0, turn: 0, size: [4, 0.05, 1.8] },
      ],
      job: { moves: [] },
      line: { from: 'conveyor-1', machine: null, to: 'pallet-1', part: structuredClone(carton) as LinePart, ...structuredClone(usual), belt: { speed: 0.2, interval: 8 }, stack: { columns: 4, rows: 3, layers: 2 } },
    },
  },
  {
    id: 'mobile',
    title: 'The mobile robot takes the parts away',
    text: 'A MiR250 drives up and waits while a UR10e puts three steel blocks on it. Then it takes them to a second table. Both robots wait for each other.',
    plays: true,
    cell: {
      name: 'Load and drive away',
      robot: { ...start, joints: [...start.joints] },
      items: [
        { id: 'table-1', kind: 'table', x: 0.35, y: 0.85, z: 0, turn: 0, size: [...kinds.table.size] },
        { id: 'fence-1', kind: 'fence', x: -0.75, y: -0.15, z: 0, turn: 90, size: [3, 0.05, 1.8] },
        { id: 'mir-1', kind: 'mir', x: 3.9, y: -1, z: 0, turn: 180, size: [...kinds.mir.size] },
        { id: 'table-2', kind: 'table', x: 4.3, y: 2.2, z: 0, turn: 0, size: [...kinds.table.size] },
        metal(1, 0.1, 0.7),
        metal(2, 0.35, 0.7),
        metal(3, 0.6, 0.7),
      ],
      job: {
        moves: [
          { part: 'box-1', to: 'mir-1', x: 0.24, y: 0, turn: 90, at: 'p1' },
          { part: 'box-2', to: 'mir-1', x: 0, y: 0, turn: 90, at: 'p1' },
          { part: 'box-3', to: 'mir-1', x: -0.24, y: 0, turn: 90, at: 'p1' },
        ],
      },
      route: {
        points: [
          { id: 'p1', x: 0.35, y: -1, stop: { kind: 'load', seconds: 5, marker: true } },
          { id: 'p2', x: 2.3, y: -1 },
          { id: 'p3', x: 2.3, y: 1.1 },
          { id: 'p4', x: 4.3, y: 1.1, stop: { kind: 'unload', seconds: 5, marker: true } },
        ],
      },
    },
  },
  {
    id: 'pallet',
    title: 'Three metal parts onto a pallet',
    text: 'A UR10e takes steel blocks of 4.5 kg from a table and sets them down on a pallet. Every movement is planned and checked first.',
    plays: true,
    cell: {
      name: 'Parts to pallet',
      robot: { model: 'ur10e', gripper: true, closed: false, joints: models.ur10e.ready.slice(), x: 0, y: 0, turn: 0 },
      items: [
        { id: 'table-1', kind: 'table', x: 0.35, y: -0.85, z: 0, turn: 0, size: [...kinds.table.size] },
        { id: 'pallet-1', kind: 'pallet', x: 0.45, y: 0.95, z: 0, turn: 0, size: [...kinds.pallet.size] },
        { id: 'fence-1', kind: 'fence', x: -0.75, y: 0, z: 0, turn: 90, size: [2.7, 0.05, 1.8] },
        metal(1, 0.1, -0.7),
        metal(2, 0.35, -0.7),
        metal(3, 0.6, -0.7),
      ],
      job: {
        moves: [
          { part: 'box-1', to: 'pallet-1', x: -0.3, y: -0.05, turn: 0 },
          { part: 'box-2', to: 'pallet-1', x: 0, y: -0.05, turn: 0 },
          { part: 'box-3', to: 'pallet-1', x: 0.3, y: -0.05, turn: 0 },
        ],
      },
    },
  },
  {
    id: 'two-arms',
    title: 'One task, two arms',
    text: 'Three cartons go from one table to another. All six arms can do it. See two of them side by side, with time, load and reach.',
    plays: true,
    against: 'irb1200',
    cell: {
      name: 'One task, two arms',
      robot: { model: 'ur5e', gripper: true, closed: false, joints: models.ur5e.ready.slice(), x: 0, y: 0, turn: 0 },
      items: [
        { id: 'table-1', kind: 'table', x: 0.12, y: -0.62, z: 0, turn: 0, size: [1, 0.6, 0.75] },
        { id: 'table-2', kind: 'table', x: 0.12, y: 0.62, z: 0, turn: 0, size: [1, 0.6, 0.75] },
        ...[-0.08, 0.12, 0.32].map((x, n): Item => ({ id: `box-${n + 1}`, kind: 'box', x, y: -0.5, z: 0.75, turn: 90, size: [...presets.carton.size], weight: presets.carton.weight, make: 'carton' })),
      ],
      job: { moves: [1, 2, 3].map((n) => ({ part: `box-${n}`, to: 'table-2', x: (n - 2) * 0.2, y: -0.12, turn: 90 })) },
    },
  },
  {
    id: 'heavy-part',
    title: 'A part that is too heavy',
    text: 'A steel block of 4.5 kg has to go from a conveyor to a table. With the gripper that is more than a UR5e may carry. Find an arm that can.',
    cell: {
      name: 'Heavy part',
      robot: { model: 'ur5e', gripper: true, closed: false, joints: models.ur5e.ready.slice(), x: 0, y: 0, turn: 0 },
      items: [
        conveyor,
        table,
        { id: 'pallet-1', kind: 'pallet', x: 1.55, y: 0.75, z: 0, turn: 90, size: [...kinds.pallet.size] },
        { id: 'fence-1', kind: 'fence', x: -0.85, y: 0.2, z: 0, turn: 90, size: [2.6, 0.05, 1.8] },
        { id: 'box-1', kind: 'box', x: 0.62, y: -0.38, z: 0.75, turn: 90, size: [...presets.metal.size], weight: 4.5, make: 'metal' },
        { id: 'box-2', kind: 'box', x: 0.62, y: -0.88, z: 0.75, turn: 90, size: [...presets.metal.size], weight: 4.5, make: 'metal' },
        { id: 'box-3', kind: 'box', x: 0.62, y: -1.38, z: 0.75, turn: 90, size: [...presets.metal.size], weight: 4.5, make: 'metal' },
        { id: 'box-4', kind: 'box', x: 1.45, y: 0.42, z: 0.144, turn: 0, size: [...presets.crate.size], weight: 12, make: 'crate' },
      ],
      task: { part: 'box-1', to: 'table-1', x: 0, y: -0.1 },
    },
  },
  {
    id: 'humanoid',
    title: 'Humanoid carries cartons',
    text: 'Apollo takes four cartons of 8 kg from a table and sets them down on a pallet. It lifts each one with both hands, and its centre of mass stays above its feet while it does. A UR10e works next to it at the same time.',
    plays: true,
    cell: {
      name: 'Humanoid carries cartons',
      robot: { ...start, joints: [...start.joints] },
      items: [
        { id: 'table-1', kind: 'table', x: 0.2, y: 0.85, z: 0, turn: 0, size: [...kinds.table.size] },
        { id: 'table-2', kind: 'table', x: 0.2, y: -0.85, z: 0, turn: 0, size: [...kinds.table.size] },
        { id: 'fence-1', kind: 'fence', x: 1.45, y: 0, z: 0, turn: 90, size: [2.6, 0.05, 1.8] },
        { id: 'table-3', kind: 'table', x: 3.4, y: 1.75, z: 0, turn: 0, size: [2.6, 0.7, 0.75] },
        { id: 'pallet-1', kind: 'pallet', x: 3.4, y: -1.1, z: 0, turn: 0, size: [...kinds.pallet.size] },
        { id: 'apollo-1', kind: 'apollo', x: 5.2, y: 0.3, z: 0, turn: 180, size: [...kinds.apollo.size] },
        ...[0, 1, 2, 3].map((n): Item => ({ id: `box-${n + 1}`, kind: 'box', x: 2.5 + n * 0.6, y: 1.57, z: 0.75, turn: 0, size: [0.4, 0.3, 0.25], weight: 8, make: 'carton' })),
        metal(5, 0, 0.7),
        metal(6, 0.2, 0.7),
        metal(7, 0.4, 0.7),
      ],
      job: {
        moves: [
          ...[[-0.3, 0.22], [0.3, 0.22], [-0.3, -0.22], [0.3, -0.22]].map(([x, y], n) => ({ part: `box-${n + 1}`, to: 'pallet-1', x, y, turn: 0, by: 'humanoid' as const })),
          ...[5, 6, 7].map((n) => ({ part: `box-${n}`, to: 'table-2', x: (n - 6) * 0.22, y: 0.12, turn: 0 })),
        ],
      },
    },
  },
  {
    id: 'humanoid-or-arm',
    title: 'Humanoid or arm?',
    text: 'The same cartons, from the same conveyor onto the same pallet. A UR10e with a vacuum gripper on one side, Apollo with its battery station on the other. See what an 8-hour shift comes to on both sides, and why.',
    plays: true,
    against: 'apollo',
    cell: {
      name: 'Humanoid or arm',
      robot: { ...start, hand: 'vacuum', joints: [...start.joints] },
      items: [
        { id: 'conveyor-1', kind: 'conveyor', x: -1.3, y: 0.9, z: 0, turn: 0, size: [2.8, 0.5, 0.75] },
        { id: 'pallet-1', kind: 'pallet', x: 0.9, y: -0.2, z: 0, turn: 90, size: [...kinds.pallet.size] },
        { id: 'apollo-1', kind: 'apollo', x: 2.6, y: 1.8, z: 0, turn: 180, size: [...kinds.apollo.size] },
        { id: 'battery-1', kind: 'battery', x: 3.6, y: 2.8, z: 0, turn: -90, size: [...kinds.battery.size] },
      ],
      job: { moves: [] },
      // A box every 8 seconds is more than either of them takes away, so the conveyor does not decide.
      line: { from: 'conveyor-1', machine: null, to: 'pallet-1', part: { make: 'large', size: [...presets.large.size], weight: presets.large.weight }, ...structuredClone(usual), belt: { speed: 0.2, interval: 8 }, stack: { columns: 2, rows: 2, layers: 2 } },
    },
  },
]
