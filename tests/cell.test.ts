/** The editor without a browser: placing, snapping, warnings, undo, saving and files. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
})

import { ROBOT, armHits, itemsOverlap, overlaps } from '../src/cell/check.ts'
import { fileName, readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { examples } from '../src/cell/examples.ts'
import { halfExtent, kindIds, kinds, surfaces } from '../src/cell/items.ts'
import type { Item, Kind } from '../src/cell/items.ts'
import { moveItem, removeItem, resizeItem, restHeight, snap } from '../src/cell/place.ts'
import { models, robotIds } from '../src/robots/models.ts'
import {
  currentCell, forgetCell, problems, resumeCell, saveCell, savedCells, startHistory, useCell,
} from '../src/state/cell.ts'
import { useStudio } from '../src/state/store.ts'

const item = (kind: Kind, x: number, y: number, more: Partial<Item> = {}): Item => ({
  id: `${kind}-1`, kind, x, y, z: 0, turn: 0, size: [...kinds[kind].size], ...more,
})
const home = { x: 0, y: 0, turn: 0 }
const cell = () => useCell.getState()
const arm = () => useStudio.getState()

/** One of everything and more, with things standing on each other. */
function buildFullCell() {
  const c = cell()
  for (const kind of kindIds) c.add(kind)
  c.add('box')
  c.add('fence')
  c.duplicate('pallet-1')
  c.turn('fence-1', 90)
  c.commit()
  c.resize('table-1', [1.6, 0.8, 0.9])
  c.commit()
  arm().setJoint(0, 0.3)
  c.commit()
}

beforeEach(async () => {
  storage.clear()
  await arm().selectRobot('ur5e')
  arm().setGripper(true)
  arm().setClosed(false)
  useCell.setState({ name: 'My cell', items: [], place: home, selected: null, snapping: true, toast: null })
  startHistory()
})

describe('placing', () => {
  it('stands a box on a table, on another box, and back on the floor', () => {
    const table = item('table', 1, 0)
    const low = item('box', 1, 0)
    low.z = restHeight(low, [table])
    expect(low.z).toBe(0.75)
    const high = { ...item('box', 1.02, 0), id: 'box-2' }
    high.z = restHeight(high, [table, low])
    expect(high.z).toBeCloseTo(0.87, 6)
    expect(restHeight(item('box', 3, 0), [table, low, high])).toBe(0)
  })

  it('takes along what stands on a table when it moves and turns', () => {
    const items = [item('table', 1, 0), item('box', 1.3, 0.1, { z: 0.75 }), item('box', 1.3, 0.1, { id: 'box-2', z: 0.87 })]
    const [table, a, b] = moveItem(items, 'table-1', { x: 2, y: 1, turn: 90 })
    expect([table.x, table.y, table.turn]).toEqual([2, 1, 90])
    for (const box of [a, b]) {
      expect(box.x).toBeCloseTo(1.9, 3)
      expect(box.y).toBeCloseTo(1.3, 3)
      expect(box.turn).toBe(90)
    }
    expect([a.z, b.z]).toEqual([0.75, 0.87])
  })

  it('leaves a box on the floor under a table alone', () => {
    const items = [item('table', 1, 0), item('box', 1, 0)]
    expect(moveItem(items, 'table-1', { x: 3 })[1].x).toBe(1)
    expect(resizeItem(items, 'table-1', [1, 0.7, 0.9])[1].z).toBe(0)
  })

  it('lets a stack down when its table is removed or gets lower', () => {
    const items = [item('table', 1, 0), item('box', 1, 0, { z: 0.75 }), item('box', 1, 0, { id: 'box-2', z: 0.87 })]
    expect(removeItem(items, 'table-1').map((i) => i.z)).toEqual([0, 0.12])
    expect(resizeItem(items, 'table-1', [1.2, 0.7, 0.5]).map((i) => i.z)).toEqual([0, 0.5, 0.62])
  })

  it('puts a box inside the machine, not on its roof', () => {
    const cnc = item('cnc', 2, 0)
    const box = item('box', 1.8, -0.2)
    box.z = restHeight(box, [cnc])
    expect(box.z).toBeCloseTo(surfaces(cnc)[0].z, 6)
    expect(itemsOverlap(cnc, box)).toBe(false)
  })

  it('snaps to edges, centres and the grid', () => {
    const other = { x: 0, y: 0, half: [0.5, 0.5] as [number, number] }
    const edge = snap({ x: 0.77, y: 0.33, half: [0.25, 0.1] }, [other], 0.04)
    expect(edge.x).toBe(0.75) // side against side
    expect(edge.guides.map((g) => g.axis)).toContain('x')
    const centre = snap({ x: 2, y: 0.02, half: [0.25, 0.1] }, [other], 0.04)
    expect(centre.y).toBe(0)
    expect(snap({ x: 2.013, y: 2.031, half: [0.2, 0.2] }, [other], 0.04)).toEqual({ x: 2, y: 2.05, guides: [] })
  })

  it('knows the box around a turned footprint', () => {
    expect(halfExtent(90, 2, 1)[0]).toBeCloseTo(0.5, 9)
    expect(halfExtent(45, 1, 1)[0]).toBeCloseTo(Math.SQRT2 / 2, 9)
  })
})

describe('overlap warnings', () => {
  it('sees two things in the same place, turned or not', () => {
    expect(itemsOverlap(item('table', 0, 0), item('table', 1.1, 0))).toBe(true)
    expect(itemsOverlap(item('table', 0, 0), item('table', 1.2, 0))).toBe(false) // side by side
    // Corner to corner: the boxes around them overlap, the tables do not.
    expect(itemsOverlap(item('table', 0, 0, { turn: 45 }), item('table', 1.05, 0.75, { turn: 45 }))).toBe(false)
  })

  it('accepts what is normal: standing on, driving under, joined fences', () => {
    expect(itemsOverlap(item('table', 0, 0), item('box', 0, 0, { z: 0.75 }))).toBe(false)
    expect(itemsOverlap(item('table', 0, 0), item('mir', 0, 0))).toBe(false)
    expect(itemsOverlap(item('fence', 0, 0), item('fence', 0.75, 0.75, { turn: 90 }))).toBe(false)
    expect(itemsOverlap(item('fence', 0, 0), item('fence', 0, 0.3, { turn: 90 }))).toBe(true)
  })

  it('protects the robot stand', () => {
    expect(overlaps([item('pallet', 0.3, 0)], home)).toEqual([[ROBOT, 'pallet-1']])
    expect(overlaps([item('pallet', 0.86, 0)], home)).toEqual([])
    expect(overlaps([item('pallet', 0.86, 0)], { ...home, x: 0.5 })).toEqual([[ROBOT, 'pallet-1']])
  })

  it('never adds or duplicates something into something else', () => {
    buildFullCell()
    expect(cell().items).toHaveLength(12)
    const before = overlaps(cell().items, cell().place)
    // Only the panel that was turned by hand and the table that was made bigger may collide.
    for (const pair of before) expect(pair.some((id) => id === 'fence-1' || id === 'table-1')).toBe(true)
  })
})

describe('arm warnings', () => {
  const state = (over = {}) => ({ model: 'ur5e' as const, gripper: false, closed: false, joints: models.ur5e.ready, ...over })

  it.each(robotIds)('%s starts clear of itself, its stand and the floor, with and without gripper', (id) => {
    for (const gripper of [false, true]) {
      const hits = armHits({ model: id, gripper, closed: false, joints: models[id].ready }, home, [])
      expect(hits).toEqual({ self: [], floor: [], stand: [], items: [] })
    }
  })

  it('sees the arm in the floor', () => {
    const q = models.ur5e.ready.slice()
    q[1] = Math.PI / 2 // straight down
    q[2] = 0
    expect(armHits(state({ joints: q }), home, []).floor.length).toBeGreaterThan(0)
  })

  it('sees the arm fold into itself', () => {
    const q = models.ur5e.ready.slice()
    q[2] = 3.1
    expect(armHits(state({ joints: q }), home, []).self.length).toBeGreaterThan(0)
  })

  it('sees the arm hit its stand', () => {
    let seen = false
    for (let elbow = 1.6; elbow < 3 && !seen; elbow += 0.05) {
      for (let shoulder = -0.6; shoulder < 0.6 && !seen; shoulder += 0.1) {
        const q = [...models.ur5e.ready]
        q[1] = shoulder
        q[2] = elbow
        seen = armHits(state({ joints: q }), home, []).stand.length > 0
      }
    }
    expect(seen).toBe(true)
  })

  it('finds the item in the way, wherever the robot stands and however it is turned', () => {
    const tool = arm().target.pos
    const box = item('cnc', tool[0] + 0.3, tool[1])
    expect(armHits(state(), home, [box]).items.map((i) => i.id)).toEqual(['cnc-1'])
    expect(armHits(state(), home, [{ ...box, x: 3 }]).items).toEqual([])
    const turned = { x: 2, y: 1, turn: 90 }
    const there = { ...box, x: 2 - box.y, y: 1 + box.x, turn: 90 }
    expect(armHits(state(), turned, [there]).items.map((i) => i.id)).toEqual(['cnc-1'])
    expect(armHits(state(), turned, [box]).items).toEqual([])
  })
})

describe('a full cell', () => {
  it('goes back step by step to the start and forward to the end', () => {
    const start = writeCell(currentCell())
    const steps = [start]
    const unsubscribe = useCell.subscribe((s, before) => {
      if (s.past.length > before.past.length) steps.push('')
    })
    buildFullCell()
    unsubscribe()
    const end = writeCell(currentCell())
    const count = cell().past.length
    expect(count).toBe(steps.length - 1)
    expect(count).toBe(15)
    const seen: string[] = []
    for (let i = 0; i < count; i++) {
      seen.push(writeCell(currentCell()))
      cell().undo()
    }
    expect(writeCell(currentCell())).toBe(start)
    expect(cell().items).toEqual([])
    cell().undo() // nothing left: nothing happens
    expect(writeCell(currentCell())).toBe(start)
    for (const state of seen.reverse()) {
      cell().redo()
      expect(writeCell(currentCell())).toBe(state)
    }
    expect(writeCell(currentCell())).toBe(end)
    expect(cell().future).toEqual([])
  })

  it('forgets the redo steps after a new change', () => {
    buildFullCell()
    cell().undo()
    cell().add('box')
    expect(cell().future).toEqual([])
  })

  it('undoes a robot swap together with its pose', async () => {
    arm().setJoint(0, 0.7)
    cell().commit()
    const pose = arm().goal
    await arm().selectRobot('panda')
    cell().commit()
    expect(arm().goal).toHaveLength(7)
    cell().undo()
    expect(arm().robotId).toBe('ur5e')
    expect(arm().goal).toEqual(pose)
    cell().redo()
    expect(arm().robotId).toBe('panda')
  })

  it('comes back the same from export and import', async () => {
    buildFullCell()
    await arm().selectRobot('iiwa14')
    arm().setJoint(3, -1)
    cell().move(ROBOT, -0.3, 0.2, 0)
    cell().turn(ROBOT, 30)
    cell().rename('Pack line')
    const file = writeCell(currentCell())
    cell().clear()
    expect(cell().items).toEqual([])
    expect(cell().importText(file)).toBe(true)
    expect(writeCell(currentCell())).toBe(file)
    expect(cell().name).toBe('Pack line')
    expect(cell().place).toEqual({ x: -0.3, y: 0.2, turn: 30 })
    cell().undo() // opening a file can be undone too
    expect(cell().items).toEqual([])
  })

  it('is still there after closing the page', () => {
    buildFullCell()
    const before = writeCell(currentCell())
    useCell.setState({ items: [], name: '', place: { x: 5, y: 5, turn: 0 } })
    arm().resetPose()
    resumeCell()
    expect(writeCell(currentCell())).toBe(before)
  })

  it('opens an example in one step, whatever order its values were written in', () => {
    const { cell: own } = examples.find((e) => e.id === 'humanoid-or-arm')!
    const before = cell().past.length
    cell().open(structuredClone(own))
    cell().commit()
    cell().commit()
    expect(cell().past.length).toBe(before + 1)
  })

  it('saves by name, replaces, lists and deletes', () => {
    buildFullCell()
    const full = { ...currentCell(), name: 'Full' }
    expect(saveCell(full)).toBe(true)
    expect(saveCell({ ...full, name: 'Empty', items: [] })).toBe(true)
    expect(saveCell({ ...full, items: full.items.slice(1) })).toBe(true)
    expect(savedCells().map((s) => [s.name, s.cell.items.length])).toEqual([['Full', 11], ['Empty', 0]])
    forgetCell('Full')
    expect(savedCells().map((s) => s.name)).toEqual(['Empty'])
  })
})

describe('broken files', () => {
  const good = (): Cell => currentCell()
  const edited = (change: (data: any) => void) => {
    const data = JSON.parse(writeCell({ ...good(), items: [item('table', 1, 0)] }))
    change(data)
    return JSON.stringify(data)
  }
  const cases: [string, () => string, RegExp][] = [
    ['an empty file', () => '', /not valid JSON/],
    ['half a file', () => writeCell(good()).slice(0, 90), /not valid JSON/],
    ['some other JSON', () => '{"hello":1}', /not a cell file/],
    ['null', () => 'null', /not a cell file/],
    ['a newer version', () => edited((d) => (d.version = 9)), /newer version/],
    ['no list of objects', () => edited((d) => delete d.items), /list of objects is missing/],
    ['an unknown object', () => edited((d) => (d.items[0].kind = 'rocket')), /Object 1 .*"rocket"/],
    ['a position that is text', () => edited((d) => (d.items[0].x = 'left')), /Object 1 \(table\): position X/],
    ['a huge table', () => edited((d) => (d.items[0].size[0] = 900)), /width is 900/],
    ['a missing size', () => edited((d) => delete d.items[0].size), /needs a width, depth and height/],
    ['an unknown robot', () => edited((d) => (d.robot.model = 'c3po')), /"c3po"/],
    ['too few joints', () => edited((d) => d.robot.joints.pop()), /needs 6 joint angles/],
    ['no robot', () => edited((d) => delete d.robot), /robot is missing/],
  ]
  it.each(cases)('explains %s and leaves the cell alone', (_, text, message) => {
    cell().add('table')
    const before = writeCell(currentCell())
    const history = cell().past.length
    expect(cell().importText(text())).toBe(false)
    expect(cell().toast?.bad).toBe(true)
    expect(cell().toast?.text).toMatch(message)
    expect(cell().toast?.text).toMatch(/Your cell has not changed/)
    expect(writeCell(currentCell())).toBe(before)
    expect(cell().past.length).toBe(history)
  })

  it('repairs what is harmless: double names and angles past a limit', () => {
    const text = edited((d) => {
      d.items.push({ ...d.items[0], x: 4 })
      d.robot.joints[2] = 99
    })
    const result = readCell(text)
    expect(result.ok && result.cell.items.map((i) => i.id)).toEqual(['table-1', 'table-2'])
    expect(result.ok && result.cell.robot.joints[2]).toBe(models.ur5e.joints[2].max)
  })

  it('starts a new cell when the saved one is damaged, and keeps the damaged text', () => {
    storage.set('rcs-cell', '{"format":')
    resumeCell()
    expect(cell().toast?.text).toMatch(/could not be read/)
    expect(storage.get('rcs-cell-unreadable')).toBe('{"format":')
  })

  it('makes a tidy file name', () => {
    expect(fileName('Pack line #2 / left')).toBe('pack-line-2-left.json')
    expect(fileName('Κελί')).toBe('cell.json')
  })
})

it('computes the problems once per change', () => {
  cell().add('pallet')
  expect(problems()).toBe(problems())
  const before = problems()
  cell().move('pallet-1', 0.2, 0, 0)
  expect(problems()).not.toBe(before)
  expect(problems().bad).toEqual(new Set([ROBOT, 'pallet-1']))
})
