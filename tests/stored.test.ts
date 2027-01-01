/**
 * The plans that come with the examples. This plans every example again and compares, so it fails
 * as soon as an example, or how the planner works, has changed and the files have not.
 * `npm run examples:plan` runs the same code and writes the files instead.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { planLine } from '../src/cell/acts.ts'
import { compareSide } from '../src/cell/compare.ts'
import { isWalker, sideInput } from '../src/cell/sides.ts'
import { examples } from '../src/cell/examples.ts'
import type { Example } from '../src/cell/examples.ts'
import { compareWalker } from '../src/humanoid/compare.ts'
import { light, resultOf } from '../src/cell/runLine.ts'
import { planAll } from '../src/humanoid/crew.ts'
import { keyOf, lineInputOf, planInputOf, writeStored } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'

const write = import.meta.env.MODE === 'write-plans'
const fileOf = (id: string) => new URL(`../src/cell/plans/${id}.json`, import.meta.url)

/** What the planner makes of a cell today. */
function make({ cell, against }: Example): Stored {
  const [task, line] = [planInputOf(cell), lineInputOf(cell)]
  const out: Stored = {}
  if (task) {
    const r = planAll(task)
    if (!r.ok) throw new Error(r.why)
    out.task = { key: keyOf(task), plan: r.plan }
  }
  if (line) {
    const r = planLine(line)
    if (!r.ok) throw new Error(r.why)
    out.line = { key: keyOf(line), kit: light(r.kit) }
  }
  if (against && isWalker(against)) {
    out.sides = [cell.robot.model, against].map((who) => {
      const job = { cell, robot: who, job: 'line' as const, mixed: true }
      const { cell: _, ...side } = isWalker(who) ? compareWalker({ ...job, robot: who }) : compareSide(job)
      if (side.why) throw new Error(side.why)
      return { key: keyOf(sideInput(cell, who, true)!), side }
    })
  }
  return JSON.parse(writeStored(out)) as Stored
}
/** The first place where two plans differ by more than another computer would round. */
function difference(a: unknown, b: unknown, at = ''): string | null {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 2e-3 * Math.max(1, Math.abs(a)) ? null : `${at}: ${a} is ${b} now`
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b ? null : `${at}: ${String(a)} is ${String(b)} now`
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) {
    const found = difference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}/${k}`)
    if (found) return found
  }
  return null
}

describe('the stored plan of', () => {
  for (const example of examples) {
    const { id, cell } = example
    if (!planInputOf(cell) && !lineInputOf(cell)) continue
    it(id, () => {
      const now = make(example)
      if (write) return writeFileSync(fileOf(id), writeStored(now))
      expect(existsSync(fileOf(id)), 'Run "npm run examples:plan"').toBe(true)
      const stored = JSON.parse(readFileSync(fileOf(id), 'utf8')) as Stored
      const hint = 'The cell or the planner has changed. Run "npm run examples:plan"'
      const keys = (s: Stored) => [s.task?.key, s.line?.key, ...(s.sides ?? []).map((o) => o.key)]
      expect(keys(stored), hint).toEqual(keys(now))
      expect(difference(stored, now), hint).toBe(null)
      // And it gives the same shift, to the part.
      const kits = (s: Stored) => [s.line?.kit, ...(s.sides ?? []).map((o) => o.side.kit)].flatMap((k) => k ?? [])
      const parts = (s: Stored) => kits(s).map((k) => resultOf(k).result.outcome.parts)
      expect(parts(stored)).toEqual(parts(now))
    })
  }
})

describe('the fingerprint of a cell', () => {
  const input = lineInputOf(examples.find((e) => e.id === 'tending')!.cell)!
  it('does not depend on the order things were written in', () => {
    const { line, ...rest } = input
    expect(keyOf({ line, ...rest })).toBe(keyOf(input))
  })
  it('changes with every number', () => {
    const others = [
      { ...input, joints: input.joints.map((q, i) => (i ? q : q + 1e-6)) },
      { ...input, line: { ...input.line, machining: 46 } },
      { ...input, items: input.items.map((i, n) => (n ? i : { ...i, x: i.x + 0.001 })) },
      { ...input, robot: 'ur5e' as const },
    ]
    expect(new Set([input, ...others].map(keyOf)).size).toBe(5)
  })
})
