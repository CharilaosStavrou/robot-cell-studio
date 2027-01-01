/** The average of many shifts, worked out in the background and kept. Which of them is played changes nothing about it. */
import { useEffect, useMemo, useState } from 'react'
import type { Kit } from '../cell/acts.ts'
import { breaks } from '../cell/faults.ts'
import { leanOf, manyShifts } from '../cell/many.ts'
import type { Lean, Many } from '../cell/many.ts'
import type { ShiftsAnswer, ShiftsJob } from '../cell/shifts.worker.ts'

const ids = new WeakMap<object, number>()
let last = 0
const idOf = (o: object) => {
  if (!ids.has(o)) ids.set(o, ++last)
  return ids.get(o)!
}
const leans = new WeakMap<object, Lean>()
/** Kits that differ only in the numbers of the line share their movements, so they are made lean once. */
function lean(kit: Kit): Lean {
  const acts = kit.walker?.acts ?? kit.acts
  let found = leans.get(acts)
  if (!found) leans.set(acts, (found = leanOf(kit)))
  return { ...found, kit: { ...found.kit, layout: kit.layout } }
}
const keyOf = ({ kit, pieces }: Lean) => {
  const { faults, ...line } = kit.layout.line
  const { shift: _, ...own } = faults!
  return `${idOf(pieces)} ${JSON.stringify([line, own])}`
}
const kept = new Map<string, Many>()
const waiting = new Map<number, { key: string; own: Lean; tell: (many: Many) => void }>()
let worker: Worker | null = null
let asked = 0
const keep = (key: string, many: Many) => {
  if (kept.size > 30) kept.delete(kept.keys().next().value!)
  kept.set(key, many)
}

/** Asks for the shifts of a line. The function it returns forgets the question. */
function ask(own: Lean, tell: (many: Many) => void): () => void {
  const key = keyOf(own)
  const found = kept.get(key)
  if (found || typeof Worker === 'undefined') {
    const many = found ?? manyShifts(own)
    keep(key, many)
    tell(many)
    return () => {}
  }
  if (!worker) {
    worker = new Worker(new URL('../cell/shifts.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, many } }: MessageEvent<ShiftsAnswer>) => {
      const w = waiting.get(id)
      waiting.delete(id)
      if (!w) return
      keep(w.key, many)
      w.tell(many)
    }
    // Then the page does it itself. That takes a moment, but nobody waits for ever.
    worker.onerror = () => {
      worker = null
      const left = [...waiting.values()]
      waiting.clear()
      for (const { key, own, tell } of left) {
        const many = manyShifts(own)
        keep(key, many)
        tell(many)
      }
    }
  }
  const id = ++asked
  waiting.set(id, { key, own, tell })
  worker.postMessage({ id, lean: own } satisfies ShiftsJob)
  return () => void waiting.delete(id)
}

/** The average of many shifts of a line that can break down. Null without breakdowns, and until it is worked out. */
export function useMany(from: Kit | Lean | null): Many | null {
  const own = useMemo(() => {
    if (!from) return null
    const it = 'pieces' in from ? from : lean(from)
    return breaks(it.kit.layout.line.faults) ? it : null
  }, [from])
  const key = own && keyOf(own)
  const [got, setGot] = useState<{ key: string; many: Many } | null>(null)
  useEffect(() => {
    if (!own || !key || kept.has(key)) return
    return ask(own, (many) => setGot({ key, many }))
    // The same key is the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return key ? (kept.get(key) ?? (got?.key === key ? got.many : null)) : null
}
/** The same at once, for the report. In tests it makes the first look find them. */
export function prepare(kit: Kit): Many | null {
  if (!breaks(kit.layout.line.faults)) return null
  const own = lean(kit)
  const key = keyOf(own)
  const many = kept.get(key) ?? manyShifts(own)
  keep(key, many)
  return many
}
