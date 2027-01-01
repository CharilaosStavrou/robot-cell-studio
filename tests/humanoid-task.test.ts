/** What a humanoid refuses and why, the fixes that are offered, and how its tasks are kept. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { easySpot } from '../src/cell/job.ts'
import { humanoidOf, kinds } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import type { Failure, PlanInput } from '../src/cell/planner.ts'
import { linkFor, readLink } from '../src/cell/share.ts'
import { planAll } from '../src/humanoid/crew.ts'
import { crewFixes } from '../src/humanoid/fixes.ts'
import { findWay, groundOf, roomAt } from '../src/humanoid/way.ts'
import { startHistory, useCell } from '../src/state/cell.ts'
import { useStudio } from '../src/state/store.ts'
import { readFileSync } from 'node:fs'
import { printsOf, stepsOf } from '../src/cell/walker.ts'
import { markOf } from '../src/cell/marks.ts'
import { reportPage } from '../src/report/page.ts'
import { HUMANOID_COMMIT } from '../src/ui/Credits.tsx'
import { alone, box, carton, cellOf, fence, pallet, table, who } from './humanoid-cells.ts'

const change = (input: PlanInput, id: string, patch: Partial<Item>): PlanInput => ({ ...input, items: input.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })
const withG1 = (input: PlanInput) => change(input, 'apollo-1', { id: 'g1-1', kind: 'g1', size: [...kinds.g1.size] })
const refusal = (input: PlanInput): Failure => {
  const result = planAll(input)
  if (result.ok) throw new Error('This was planned')
  return result
}
/** What the cell is like after a click on a fix. */
const fixed = (input: PlanInput, failure: Failure): PlanInput[] =>
  crewFixes(input, failure).map((f) => ({ ...input, ...('items' in f && f.items && { items: f.items }), ...('moves' in f && f.moves && { moves: f.moves }) }))

describe('a humanoid says why it cannot do something', () => {
  it('too heavy, and offers the other one', () => {
    const input = withG1(alone)
    const no = refusal(input)
    expect(no).toMatchObject({ cause: 'heavy', move: 0 })
    expect(no.why).toBe('Box 1 weighs 8 kg. G1 EDU lifts up to 3 kg.')
    const [next] = fixed(input, no)
    expect(humanoidOf(next.items)?.kind).toBe('apollo')
    expect(planAll(next).ok).toBe(true)
    // At the limit it works, and just above it not. The value is not doubled for two hands.
    expect(refusal(change(withG1(alone), 'box-1', { weight: 3.01 })).cause).toBe('heavy')
    expect(refusal(change(alone, 'box-1', { weight: 25.1 })).why).toContain('25.1 kg')
  })

  it('too wide or too flat for the hands', () => {
    expect(refusal(change(alone, 'box-1', { size: [0.8, 0.75, 0.3], y: 1.65 })).why).toMatch(/cannot hold Box 1, which is 800 × 750 × 300 mm/)
    expect(refusal(change(alone, 'box-1', { size: [0.3, 0.3, 0.05] })).cause).toBe('size')
  })

  it('too high, and offers a lower table', () => {
    const input = change(change(withG1(alone), 'table-1', { size: [1.2, 0.7, 1.25] }), 'box-1', { z: 1.25, weight: 2, size: [0.3, 0.2, 0.2], y: 1.38 })
    const no = refusal(input)
    expect(no).toMatchObject({ cause: 'height', end: 'part' })
    const [next] = fixed(input, no)
    expect(next.items.find((i) => i.id === 'table-1')!.size[2]).toBeLessThan(1)
    expect(planAll(next).ok).toBe(true)
  })

  it('too low, on the floor, and offers the table', () => {
    for (const kind of [alone, change(withG1(alone), 'box-1', { size: [0.3, 0.2, 0.2], weight: 2 })]) {
      const input = change(kind, 'box-1', { z: 0, y: 0.2 })
      const no = refusal(input)
      expect(no).toMatchObject({ cause: 'height', end: 'part' })
      expect(no.why).toMatch(/^Box 1 stands on the floor\. That is too low for .* From about 100 mm works\.$/)
      const [next] = fixed(input, no)
      expect(next.items.find((i) => i.id === 'box-1')!.z).toBeGreaterThan(0.1)
      expect(planAll(next).ok).toBe(true)
    }
  })

  it('looks at the box before its destination, and at both heights before anything else', () => {
    // Everything is wrong here: the box is on the floor, its spot is far from the edge, and a wall stands all around the pallet.
    const walls = [fence(1, 3, -0.6, 2.4), fence(2, 3, -1.8, 2.4), fence(3, 1.9, -1.2, 1.2, 90), fence(4, 4.1, -1.2, 1.2, 90)]
    const wrong = { ...change(alone, 'box-1', { z: 0, y: 0.2 }), moves: [{ ...alone.moves[0], y: 0 }] }
    expect(refusal({ ...wrong, items: [...wrong.items, ...walls] })).toMatchObject({ cause: 'height', end: 'part' })
    // With a box that it can take, the destination is what is wrong.
    expect(refusal({ ...alone, items: [...alone.items, ...walls] }).end).toBe('spot')
    // And a table that is too high for the arms is the reason, whatever stands in front of it.
    const high = change(change(wrong, 'table-1', { size: [1.2, 0.7, 1.9] }), 'box-1', { z: 1.9, y: 1.4 })
    expect(refusal({ ...high, items: [...high.items, ...walls] }).why).toMatch(/^1900 mm is too high for Apollo with Box 1\. Up to about \d+ mm works\.$/)
  })

  it('too far from the edge, and brings the spot closer to it', () => {
    const deep: Item = { ...table(2, 3, -1.6, [1.6, 1.6, 0.5]) }
    const input = { ...alone, items: [...alone.items.filter((i) => i.id !== 'pallet-1'), deep], moves: [{ ...alone.moves[0], to: 'table-2', y: 0 }] }
    const no = refusal(input)
    expect(no).toMatchObject({ cause: 'edge', end: 'spot' })
    expect(no.why).toBe('The spot is 800 mm from the edge of Table 2. Apollo cannot reach that far over it.')
    const [next] = fixed(input, no)
    expect(Math.max(...[next.moves[0].x, next.moves[0].y].map(Math.abs))).toBeGreaterThan(0.3)
    expect(planAll(next).ok).toBe(true)
  })

  it('no way through, when everything is behind a fence', () => {
    const walls = [fence(1, 1.2, 0.2, 6, 90), fence(2, 3, 3.2, 3.6), fence(3, 3, -2.8, 3.6), fence(4, 4.8, 0.2, 6, 90)]
    const no = refusal({ ...change(alone, 'apollo-1', { x: 7 }), items: [...change(alone, 'apollo-1', { x: 7 }).items, ...walls] })
    expect(no).toMatchObject({ cause: 'way' })
    expect(no.why).toMatch(/Apollo finds no free way to Box 1\. It needs a lane about \d+ mm wide/)
  })

  it('taken, covered, and a MiR250 that drives', () => {
    expect(refusal({ ...alone, items: [...alone.items, box(2, 3, -1, 0.144, carton, 1)] })).toMatchObject({ cause: 'taken', blocker: 'box-2' })
    expect(refusal({ ...alone, items: [...alone.items, box(2, 3, 1.4, 1, [0.2, 0.2, 0.2], 1)] })).toMatchObject({ cause: 'covered', blocker: 'box-2' })
    const mir: Item = { id: 'mir-1', kind: 'mir', x: 0, y: -3, z: 0, turn: 0, size: [...kinds.mir.size] }
    expect(refusal({ ...alone, items: [...alone.items, mir], moves: [{ ...alone.moves[0], to: 'mir-1' }], route: { points: [{ id: 'p1', x: 5, y: -3 }] } }).why).toContain('only while it has no path')
  })
})

describe('the way over the floor', () => {
  const girth = { side: 0.47, round: 0.7 }
  it('is straight when it is free, and keeps its distance around corners', () => {
    const ground = groundOf([table(1, 2, 0, [0.7, 3, 0.75])], { x: 4, y: -2, turn: 0 })
    expect(findWay(ground, [0, 3], [4, 3], girth)).toEqual([])
    const corners = findWay(ground, [0, 0], [4, 0], girth)!
    const way = [[0, 0], ...corners, [4, 0]]
    expect(corners.length).toBeGreaterThan(0)
    corners.forEach(([x, y]) => expect(roomAt(ground, x, y)).toBeGreaterThanOrEqual(girth.round - 1e-9))
    way.slice(1).forEach(([x, y], i) => {
      for (let t = 0; t <= 1; t += 0.02) expect(roomAt(ground, way[i][0] + (x - way[i][0]) * t, way[i][1] + (y - way[i][1]) * t)).toBeGreaterThan(girth.side - 0.02)
    })
  })
  it('goes through a gap only when it is wide enough', () => {
    const wall = (gap: number) => groundOf([fence(1, 0, 2 + gap / 2, 4, 90), fence(2, 0, -2 - gap / 2, 4, 90), fence(3, 0, 4.5, 6), fence(4, 0, -4.5, 6), fence(5, -3, 0, 9, 90)], null)
    expect(findWay(wall(1.1), [-1.5, 0], [1.5, 0.2], girth)).not.toBeNull()
    expect(findWay(wall(0.8), [-1.5, 0], [1.5, 0.2], girth)).toBeNull()
  })
})

describe('a cell with a humanoid', () => {
  const cell = (input: PlanInput): Cell => ({ name: 'Humanoid', robot: { model: input.robot, gripper: true, closed: false, joints: input.joints, ...input.place }, items: input.items, job: { moves: input.moves } })
  const read = (data: unknown) => readCell(JSON.stringify({ format: 'robot-cell-studio', version: 1, ...(data as object) }))

  it('is the same after saving and after a link', async () => {
    const own = cell(change(alone, 'apollo-1', { pace: 0.5 }))
    const again = readCell(writeCell(own))
    expect(again.ok && again.cell.items).toEqual(own.items)
    expect(again.ok && again.cell.job).toEqual(own.job)
    const link = await readLink(new URL((await linkFor(own, 'https://example.com/'))!).hash)
    expect(link.ok && writeCell(link.cell)).toBe(again.ok && writeCell(again.cell))
  })
  it('is read as strictly as everything else', () => {
    const own = cell(alone)
    for (const pace of [0, 0.29, 0.71, 5, '0.5', null]) {
      const r = read({ ...own, items: own.items.map((i) => (i.id === 'apollo-1' ? { ...i, pace } : i)) })
      expect(r.ok ? 'read' : r.message).toMatch(/Object 3 \(apollo\): walking speed/)
    }
    // The size is not up to the file, and a second humanoid is left out.
    const two = read({ ...own, items: [...own.items.map((i) => (i.id === 'apollo-1' ? { ...i, size: [9, 9, 9] } : i)), who('g1', 0, 3, 0)] })
    expect(two.ok && [two.dropped, two.cell.items.filter((i) => i.kind === 'g1' || i.kind === 'apollo').map((i) => [i.id, i.size])]).toEqual([1, [['apollo-1', [...kinds.apollo.size]]]])
    // Nobody else can be asked to do a move, and a humanoid only when there is one.
    for (const by of ['arm', 'robot', 1, null, {}]) {
      const r = read({ ...own, job: { moves: [{ ...own.job!.moves[0], by }] } })
      expect(r.ok && [r.lost, r.cell.job!.moves]).toEqual([1, []])
    }
    const none = read({ ...own, items: own.items.filter((i) => i.id !== 'apollo-1') })
    expect(none.ok && [none.lost, none.cell.job!.moves]).toEqual([1, []])
    // A walking speed means nothing on a table.
    const odd = read({ ...own, items: own.items.map((i) => (i.id === 'table-1' ? { ...i, pace: 0.5 } : i)) })
    expect(odd.ok && 'pace' in odd.cell.items.find((i) => i.id === 'table-1')!).toBe(false)
  })
})

describe('teaching a humanoid', () => {
  const s = () => useCell.getState()
  beforeEach(async () => {
    await useStudio.getState().selectRobot('ur10e')
    useCell.setState({ items: [], doer: 'arm' })
    startHistory()
    s().open({ name: 'Test', items: [table(1, 3, 1.6), pallet(1, 3, -1.2), box(1, 3, 1.4, 0.75, carton, 8)], robot: { model: 'ur10e', gripper: true, closed: false, joints: cellOf([], []).joints, x: 0, y: 0, turn: 0 } })
  })
  it('keeps one humanoid in a cell, and gives it the next part', () => {
    expect(s().doer).toBe('arm')
    s().add('apollo')
    expect(s().doer).toBe('humanoid')
    s().add('g1')
    expect(s().drop('g1', 5, 5)).toBe('apollo-1')
    s().duplicate('apollo-1')
    expect(s().items.filter((i) => i.kind === 'apollo' || i.kind === 'g1').map((i) => i.id)).toEqual(['apollo-1'])
    expect(s().toast?.text).toContain('One humanoid per cell')
  })
  it('puts a box near the edge of a pallet when the middle is clicked', () => {
    s().add('apollo')
    s().teach('box-1', 'pallet-1', [3, -1.2])
    const [move] = s().job.moves
    expect(move.by).toBe('humanoid')
    expect(Math.abs(move.y)).toBeCloseTo(0.4 - 0.15 - 0.03, 3)
    // A click near an edge stays where it is.
    expect(easySpot(s().items[2], s().items[1], [0.1, 0.2], [0, 0])).toEqual([0.1, 0.2])
    // The arm takes the click as it is.
    s().set({ doer: 'arm' })
    s().teach('box-1', 'pallet-1', [3, -1.2])
    expect(s().job.moves[1].by).toBeUndefined()
    expect(s().job.moves[1].y).toBeCloseTo(0, 3)
  })
  it('takes its parts out of the task when it goes, and undo brings back both', () => {
    s().add('apollo')
    s().teach('box-1', 'pallet-1', [3, -1])
    s().remove('apollo-1')
    expect(s().job.moves).toEqual([])
    s().undo()
    expect(s().job.moves).toHaveLength(1)
    expect(humanoidOf(s().items)?.id).toBe('apollo-1')
    expect(s().doer).toBe('humanoid')
  })
})

describe('what is drawn and written about a humanoid', () => {
  it('has every footstep in the plan from above, each foot in one place at a time', () => {
    const result = planAll(alone)
    if (!result.ok) throw new Error(result.why)
    const walker = result.plan.walker!
    const { prints, line } = printsOf(walker)
    const steps = walker.jobs.reduce((n, j) => n + j.plan.steps.length, 0)
    expect(prints).toHaveLength(steps + 2)
    expect(line).toHaveLength(steps + 1)
    for (let t = 0; t < result.plan.seconds; t += 0.05) {
      const down = prints.filter((p) => p.from <= t && p.to >= t).length
      expect([1, 2]).toContain(down)
    }
    // For one box: its own steps, and the two feet that it begins on.
    for (const job of walker.jobs) expect(stepsOf(prints, job)).toHaveLength(job.plan.steps.length + 2)
    const { robot, gripper, closed, joints, place, items, moves } = alone
    const pdf = reportPage({ cell: { name: 'Apollo', robot: { model: robot, gripper, closed, joints, ...place }, items, job: { moves } }, picture: null, date: '1 January 2027', line: null, plan: result.plan, drawText: () => null })
    const text = [...Buffer.from(pdf.bytes('Apollo')).toString('latin1').matchAll(/<([0-9a-f]*)> Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')).join(' ')
    for (const words of ['Apptronik Apollo', '8.0 of 25 kg', 'Walking and turning, assumed', 'Balance while walking', 'Small shapes: footsteps']) expect(text).toContain(words)
  })
  it('names the commit that both models come from', () => {
    for (const id of ['apollo', 'g1']) expect(JSON.parse(readFileSync(`src/robots/data/${id}.json`, 'utf8')).source.commit.slice(0, 7)).toBe(HUMANOID_COMMIT)
  })
})

describe('the mark over a box', () => {
  it('goes by the robot that has to carry it', () => {
    const items = alone.items
    const carton8 = items.find((i) => i.id === 'box-1')!
    const heavy = { ...carton8, weight: 30 }
    // In the task of Apollo 8 kg are fine, whoever is chosen for the next part.
    expect(markOf(carton8, items, alone.moves, 'arm', 'ur5e', true)).toBeNull()
    expect(markOf(heavy, items, alone.moves, 'arm', 'ur5e', true)).toBe('Too heavy')
    // Outside the task the chosen robot counts, and without a humanoid always the arm.
    expect(markOf(carton8, items, [], 'arm', 'ur5e', true)).toBe('Too heavy')
    expect(markOf(carton8, items, [], 'humanoid', 'ur5e', true)).toBeNull()
    expect(markOf(carton8, items.filter((i) => i.kind !== 'apollo'), [], 'humanoid', 'ur5e', true)).toBe('Too heavy')
    expect(markOf({ ...carton8, size: [0.3, 0.3, 0.05] }, items, alone.moves, 'arm', 'ur5e', true)).toBe('Wrong size')
  })
})
