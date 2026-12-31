/**
 * Browsers do not agree on the last digit of a sine. This plans with maths libraries that are off
 * by one there, as another browser may have, and asks for the same plan, reason and fixes.
 */
import { afterEach, expect, it } from 'vitest'
import { cells, fresh } from './humanoid-same.ts'

const FUNCTIONS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'exp', 'log', 'pow', 'hypot'] as const
const exact = Object.fromEntries(FUNCTIONS.map((f) => [f, Math[f]])) as Record<(typeof FUNCTIONS)[number], unknown>
const restore = () => void Object.assign(Math, exact)
afterEach(restore)
/** Results of the maths library that are off by one in the last place, or not, always the same way for the same numbers. */
function otherMaths(seed: number) {
  const value = new Float64Array(1)
  const bits = new BigInt64Array(value.buffer)
  for (const f of FUNCTIONS) {
    const real = exact[f] as (...a: number[]) => number
    Object.assign(Math, {
      [f]: (...args: number[]) => {
        const v = real(...args)
        // What every library gets right stays right.
        if (!Number.isFinite(v) || v === 0 || Math.abs(v) === 1 || (f === 'hypot' && args.includes(0))) return v
        let mix = seed
        for (const a of args) {
          value[0] = a
          mix = Math.imul(mix ^ Number(bits[0] & 0xffffffffn), 0x9e3779b1) ^ (mix >>> 15)
          mix = Math.imul(mix ^ Number((bits[0] >> 32n) & 0xffffffffn), 0x85ebca6b) ^ (mix >>> 13)
        }
        value[0] = v
        bits[0] += BigInt(((mix >>> 0) % 3) - 1)
        return value[0]
      },
    })
  }
}
/** The first place where two answers differ by more than a thousandth of a millimetre. */
function difference(a: unknown, b: unknown, at = ''): string | null {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6 ? null : `${at}: ${a} and ${b}`
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b ? null : `${at}: ${String(a)} and ${String(b)}`
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = difference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}/${k}`)
    if (found) return found
  }
  return null
}

it.each(Object.entries(cells))('%s: the same with other last digits', async (_, cell) => {
  const wanted = (await fresh()).ask(cell)
  for (const seed of [1, 2]) {
    otherMaths(seed)
    const got = (await fresh()).ask(cell)
    restore()
    expect(difference(wanted, got)).toBeNull()
  }
})
it('stops at the same place with other last digits', async () => {
  const wanted = (await fresh()).short()
  otherMaths(3)
  const got = (await fresh()).short()
  restore()
  expect(difference(wanted, got)).toBeNull()
})
