/** The short name of a robot. */
import { isWalker } from '../cell/sides.ts'
import type { Doer } from '../cell/sides.ts'
import { catalog } from '../robots/catalog.ts'
import { humanoidCatalog } from '../robots/humanoidCatalog.ts'

export const nameOf = (who: Doer) => (isWalker(who) ? humanoidCatalog[who].short : (catalog[who].short ?? catalog[who].name))
