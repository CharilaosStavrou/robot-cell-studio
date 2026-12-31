/**
 * The same cell gets the same answer on every computer. Nothing in the planning may look at a
 * clock or at chance, or remember what was asked before. See humanoid-digits.test.ts for the rest.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { cells, fresh, hopeless } from './humanoid-same.ts'

/** Every file that a worker loads. */
function filesOf(start: string, found = new Set<string>()): Set<string> {
  if (found.has(start)) return found
  found.add(start)
  const text = readFileSync(start, 'utf8')
  for (const [, type, from] of text.matchAll(/(?:import|export)\s+(type\s)?[^'"]*?from\s+'(\.[^']+)'/g)) if (!type && from.endsWith('.ts')) filesOf(join(dirname(start), from), found)
  for (const [, from] of text.matchAll(/import\(\s*'(\.[^']+\.ts)'/g)) filesOf(join(dirname(start), from), found)
  return found
}
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
const CLOCK = /\b(performance|Date|hrtime|setTimeout|setInterval|requestAnimationFrame|timeStamp|Temporal)\b|Math\.random|\bcrypto\b|hardwareConcurrency|deviceMemory|\bnavigator\b/

describe('planning', () => {
  const workers = readdirSync('src/cell').filter((f) => f.endsWith('.worker.ts'))
  it.each(workers)('has no clock and no chance in anything that %s loads', (worker) => {
    const files = [...filesOf(join('src/cell', worker))]
    // So that this test cannot pass by looking at nothing.
    if (worker === 'humanoid.worker.ts') for (const f of ['crew', 'fixes', 'task', 'way', 'stance', 'lookout']) expect(files).toContain(`src/humanoid/${f}.ts`)
    expect(files).toContain('src/cell/planner.ts')
    const found = files.flatMap((f) => code(readFileSync(f, 'utf8')).split('\n').flatMap((line) => (CLOCK.test(line) ? [`${f}: ${line.trim()}`] : [])))
    expect(found).toEqual([])
  })
  it('would notice one', () => {
    for (const line of ['const until = performance.now() + 14_000', 'if (Date.now() > end) break', 'x += Math.random()', 'new Date()', 'crypto.getRandomValues(a)']) expect(CLOCK.test(code(line))).toBe(true)
    expect(CLOCK.test(code('/** Looks, not Date.now(). */ let updated = 1 // no performance here'))).toBe(false)
  })

  it.each(Object.entries({ ...cells, 'a box too big for its spot': hopeless }))('works with clocks and chance taken away: %s', async (_, cell) => {
    const { ask } = await fresh()
    const no = () => {
      throw new Error('The planning looked at a clock or at chance')
    }
    const spies = [vi.spyOn(performance, 'now'), vi.spyOn(Date, 'now'), vi.spyOn(Math, 'random')].map((s) => s.mockImplementation(no))
    let got: ReturnType<typeof ask> | null = null
    try {
      got = ask(cell)
    } finally {
      spies.forEach((s) => s.mockRestore())
    }
    if (cell === hopeless) expect(got).toMatchObject({ result: { ok: false, cause: 'tight', end: 'spot' }, fixes: [] })
    else expect(got.result.ok || got.fixes.length).toBeTruthy()
  })

  it('does not depend on what was planned before', async () => {
    const used = await fresh()
    const all = Object.values(cells)
    const [once, twice] = [0, 1].map(() => all.map((c) => JSON.stringify(used.ask(c))))
    expect(twice).toEqual(once)
    for (const [i, cell] of all.entries()) expect(JSON.stringify((await fresh()).ask(cell))).toBe(once[i])
  })
  it('stops at the same place when the search is cut short', async () => {
    const used = await fresh()
    used.ask(cells['a box on the floor'])
    const wanted = (await fresh()).short()
    expect(used.short()).toEqual(wanted)
    // Too few looks for a plan give a reason, and enough of them a plan.
    expect(wanted.map((r) => r.ok)).toEqual([false, false, true])
  })
})
