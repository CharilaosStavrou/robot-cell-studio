/**
 * Browsers do not agree on the last digit of a sine. This plans with maths libraries that are off
 * by one there, as another browser may have, and asks for the same plan, reason and fixes.
 */
import { afterEach, expect, it } from 'vitest'
import { cells, fresh } from './humanoid-same.ts'
import { difference, otherMaths, restore } from './other-maths.ts'

afterEach(restore)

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
