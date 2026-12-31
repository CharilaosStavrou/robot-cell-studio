/** Plans the fixed layout again and compares it with the stored plan. `npm run humanoid:plan` writes the file instead. */
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { sliceInput } from '../src/humanoid/slice.ts'
import { planCarry } from '../src/humanoid/task.ts'

const file = 'src/humanoid/slice.json'
const tidy = (v: unknown) => JSON.stringify(v, (_, n: unknown) => (typeof n === 'number' ? Math.round(n * 1e9) / 1e9 : n)) + '\n'

/** The first place where two plans differ by more than another computer would round. */
function difference(a: unknown, b: unknown, at = ''): string | null {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-4 ? null : `${at}: ${a} is ${b} now`
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b ? null : `${at}: ${String(a)} is ${String(b)} now`
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = difference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}/${k}`)
    if (found) return found
  }
  return null
}

it('plans the fixed layout to the end, as it is stored', () => {
  const result = planCarry(sliceInput)
  expect(result.ok).toBe(true)
  if (!result.ok) return
  if (import.meta.env.MODE === 'write-plans') return writeFileSync(file, tidy(result.plan))
  expect(difference(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(tidy(result.plan)))).toBeNull()
}, 60_000)
