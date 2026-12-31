/** The two humanoids as items of a cell. */
import { humanoidOf, kinds } from './items.ts'
import type { Item } from './items.ts'

/** The same cell with the other humanoid on the same spot. Its task and walking speed stay. */
export function swapped(items: readonly Item[], kind: 'apollo' | 'g1'): Item[] {
  const me = humanoidOf(items)
  return items.map((i): Item => (i === me ? { ...i, id: `${kind}-1`, kind, size: [...kinds[kind].size] } : i))
}
