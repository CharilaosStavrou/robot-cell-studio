/**
 * How much the planner may look at before it gives up. It counts looks at the body and never
 * seconds, so a cell gets the same plan, the same reason and the same fixes on a fast computer,
 * on a slow one and on a phone. Only the time until the answer differs.
 */
let work = 0
/** What a look at the whole body counts, and one at both arms alone, which is less work. Whole numbers, so that nothing is lost in a sum. */
const BODY = 20
export const ARMS = 3
export const looks = (count: number) => count * BODY
/** The planner has looked at something. */
export const looked = (much = BODY) => {
  work += much
}

/** Room for some looks from now on. */
export function allowance(limit: number) {
  const began = work
  return { spent: () => work - began, left: () => Math.max(0, began + limit - work), over: () => work - began > limit }
}
/**
 * A cost or a distance without its last digits. Browsers do not agree on the last digit of a sine.
 * Where two ways are equally good, that digit would choose between them, and differently elsewhere.
 */
export const tidy = (value: number) => Math.round(value * 1e7) / 1e7
/** What is kept for later must cost nothing, or an answer would depend on what was asked before. */
export function forFree<T>(ask: () => T): T {
  const before = work
  const result = ask()
  work = before
  return result
}
