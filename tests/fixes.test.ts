/** Tasks that cannot work, the fixes on offer, and filling a pallet. */
import { describe, expect, it } from 'vitest'
import { findFixes } from '../src/cell/fixes.ts'
import { itemsAfter, gridMoves, gridRoom } from '../src/cell/job.ts'
import { kinds, surfaces } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import { planJob } from '../src/cell/planner.ts'
import { models } from '../src/robots/models.ts'

import { place, table, part, move, input, pair, good, audit } from './task.ts'

describe('tasks that cannot work', () => {
  it('says that a part is too heavy, with the words of the shared check, and finds an arm', () => {
    const items = [table(1, 0.1, -0.75), table(2, 0.1, 0.75), part(1, 0.15, -0.6, 0.6, 4.5)]
    const i = input('ur5e', items, [move(1, 'table-2', 0, -0.1)])
    const r = planJob(i)
    expect(r).toMatchObject({ ok: false, cause: 'load', why: 'Box 1: Too heavy: 5.4 kg of 5 kg, including the gripper.' })
    if (r.ok) return
    const fixes = findFixes(i, r)
    expect(fixes[0]).toMatchObject({ kind: 'robot' })
    const [fix] = fixes
    if (fix.kind === 'robot') good({ ...i, robot: fix.robot, joints: models[fix.robot].ready.slice() })
  })

  it('says that a table is out of reach and moves it closer', () => {
    const items = [table(1, 0.1, -0.62), table(2, 0.1, 1.3), part(1, 0.15, -0.5)]
    const i = input('ur5e', items, [move(1, 'table-2')])
    const r = planJob(i)
    expect(r).toMatchObject({ ok: false, cause: 'reach', end: 'spot' })
    if (r.ok) return
    const fix = findFixes(i, r).find((f) => f.kind === 'items')
    expect(fix?.button).toBe('Move Table 2')
    if (fix?.kind === 'items') good({ ...i, items: fix.items })
  })

  it('offers a stronger arm together with a closer table when one of them is not enough', () => {
    const i = input('ur5e', [table(1, 0.1, -0.62), table(2, 0.1, 1.3), part(1, 0.15, -0.5, 0.6, 4.5)], [move(1, 'table-2')])
    const r = planJob(i)
    expect(r).toMatchObject({ ok: false, cause: 'load' })
    if (r.ok) return
    const [fix] = findFixes(i, r)
    expect(fix?.kind).toBe('robot')
    if (fix?.kind !== 'robot') return
    expect(fix.items).toBeDefined()
    good({ ...i, robot: fix.robot, items: fix.items!, joints: models[fix.robot].ready.slice() })
  })

  it('does not put a part where another one stands, or take one from below another', () => {
    const items = [...pair(), part(2, 0.1, 0.62)]
    const taken = planJob(input('ur5e', items, [move(1, 'table-2')]))
    expect(taken).toMatchObject({ ok: false, cause: 'taken', blocker: 'box-2' })
    const stack = [...pair(), part(2, 0.15, -0.5, 0.66)]
    const i = input('ur5e', stack, [move(1, 'table-2', -0.2), move(2, 'table-2', 0.2)])
    const covered = planJob(i)
    expect(covered).toMatchObject({ ok: false, cause: 'covered', blocker: 'box-2' })
    if (covered.ok) return
    expect(findFixes(i, covered)[0]).toMatchObject({ kind: 'moves', button: 'Change the order' })
  })

  it('needs a gripper and a free start pose', () => {
    expect(planJob(input('ur5e', pair(), [move(1, 'table-2')], { gripper: false }))).toMatchObject({ cause: 'no-gripper' })
    const blocked = input('ur5e', [...pair(), { ...table(3, 0.5, 0.1), size: [0.4, 0.4, 0.7] }], [move(1, 'table-2')])
    expect(planJob(blocked)).toMatchObject({ cause: 'start', blocker: null })
  })
})

describe('filling a pallet', () => {
  const pallet: Item = { id: 'pallet-1', kind: 'pallet', x: 0.2, y: 0.8, z: 0, turn: 0, size: [...kinds.pallet.size] }
  it('lays a grid inside the edges, the far row first', () => {
    const parts = [1, 2, 3, 4, 5, 6].map((n) => part(n, 0.15 * n - 0.4, -0.5))
    const room = gridRoom(parts[0], pallet)
    expect(room.columns).toBeGreaterThanOrEqual(8)
    const moves = gridMoves(parts, pallet, { columns: 3, rows: 2 }, place, [pallet, ...parts])
    expect(moves).toHaveLength(6)
    expect(moves.slice(0, 3).every((m) => m.y > 0) && moves.slice(3).every((m) => m.y < 0)).toBe(true)
    const world = itemsAfter([pallet, ...parts], moves)
    const { half } = surfaces(pallet)[0]
    for (const p of world.slice(1)) {
      expect(p.z).toBeCloseTo(0.144, 9)
      expect(Math.abs(p.x - 0.2) + p.size[0] / 2).toBeLessThanOrEqual(half[0] + 1e-9)
    }
  })
  it('plans a grid part by part, around what is already there', () => {
    const parts = [1, 2, 3, 4].map((n) => part(n, 0.2 * n - 0.4, -0.5))
    const items = [table(1, 0.1, -0.62), { ...pallet, y: 0.7 }, ...parts]
    const plan = good(input('ur5e', items, gridMoves(parts, items[1], { columns: 2, rows: 2 }, place, items)))
    expect(audit(plan, 0.04).collisions).toEqual([])
    expect(plan.steps).toHaveLength(4 * 7 + 1)
  })
})
