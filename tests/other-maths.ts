/** Maths libraries that are off by one in the last digit, as another browser may have, and a way to compare two answers. */
const FUNCTIONS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'exp', 'log', 'pow', 'hypot'] as const
const exact = Object.fromEntries(FUNCTIONS.map((f) => [f, Math[f]])) as Record<(typeof FUNCTIONS)[number], unknown>
export const restore = () => void Object.assign(Math, exact)
/** Results of the maths library that are off by one in the last place, or not, always the same way for the same numbers. */
export function otherMaths(seed: number) {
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
/** The first place where two answers differ by more than a thousandth of a millimetre, or another limit. */
export function difference(a: unknown, b: unknown, at = '', limit = 1e-6): string | null {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < limit ? null : `${at}: ${a} and ${b}`
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b ? null : `${at}: ${String(a)} and ${String(b)}`
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = difference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}/${k}`, limit)
    if (found) return found
  }
  return null
}
