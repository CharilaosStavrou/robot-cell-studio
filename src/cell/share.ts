/**
 * A cell as a link. The cell is packed into the part of the address after the "#", which browsers
 * never send to a server. Whatever comes in this way is treated like an unknown file: its size is
 * limited before and while it is unpacked, and `readCell` checks every value.
 */
import { MAX_FILE, readCell, writeCell } from './file.ts'
import type { Cell, ReadResult } from './file.ts'

/** Longer addresses get cut by some mail and chat programs. */
export const MAX_LINK = 6000
/** Unpacked. A cell that fits in a link is far smaller than this; anything larger is not a cell. */
const MAX_TEXT = Math.min(MAX_FILE, 300_000)
const KEY = '#cell='

async function through(bytes: Uint8Array, by: TransformStream<BufferSource, Uint8Array>, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(by as unknown as TransformStream<Uint8Array, Uint8Array>).getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel().catch(() => {})
      throw new Error('too large')
    }
    parts.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** The whole address, or null when the cell is too large for one. */
export async function linkFor(cell: Cell, page: string): Promise<string | null> {
  // Written without the line breaks of a file.
  const text = JSON.stringify(JSON.parse(writeCell(cell)))
  const packed = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'))
  let raw = ''
  for (const b of packed) raw += String.fromCharCode(b)
  const link = page.split('#')[0] + KEY + btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return link.length <= MAX_LINK ? link : null
}

export const isShared = (hash: string) => hash.startsWith(KEY)

/** Reads the cell in an address. It never throws. */
export async function readLink(hash: string): Promise<ReadResult> {
  const broken: ReadResult = { ok: false, message: 'This link is damaged or incomplete. Ask for it again, or for the cell as a file.' }
  const code = hash.slice(KEY.length)
  if (!isShared(hash) || !code || code.length > 2 * MAX_LINK || !/^[\w-]+$/.test(code)) return broken
  try {
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'))
    const text = await through(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'), MAX_TEXT)
    const result = readCell(new TextDecoder().decode(text))
    return result.ok || !/JSON/.test(result.message) ? result : broken
  } catch {
    return broken
  }
}
