/** Links with a whole cell inside. Whatever arrives this way comes from a stranger. */
import { describe, expect, it } from 'vitest'
import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { MAX_LINK, linkFor, readLink } from '../src/cell/share.ts'

const page = 'https://example.org/?studio=dark#old'
const hashOf = (link: string) => link.slice(link.indexOf('#'))
/** Packs any text the way a link does, without the checks of the app. */
async function pack(text: string) {
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
  return '#cell=' + Buffer.from(bytes).toString('base64url')
}
const first = examples[0].cell

describe('share link', () => {
  it.each(examples.map((e) => [e.id, e.cell] as const))('%s comes back exactly as it was', async (_, cell) => {
    const link = await linkFor(cell, page)
    expect(link!.length).toBeLessThanOrEqual(MAX_LINK)
    expect(link!.startsWith('https://example.org/?studio=dark#cell=')).toBe(true)
    const back = await readLink(hashOf(link!))
    const file = readCell(writeCell(cell))
    expect(back).toEqual(file)
    expect(back.ok).toBe(true)
  })

  it('keeps names in any language', async () => {
    const name = 'Κελί με ρομπότ 机器人'
    const back = await readLink(hashOf((await linkFor({ ...first, name }, page))!))
    expect(back.ok && back.cell.name).toBe(name)
  })

  it('gives no link when the cell is too large for one', async () => {
    const box = first.items.find((i) => i.kind === 'box') ?? examples.flatMap((e) => e.cell.items).find((i) => i.kind === 'box')!
    // Uneven places do not pack well, as in a real cell.
    const items = Array.from({ length: 200 }, (_, i) => ({ ...box, id: `box-${i + 1}`, x: Math.sin(i * 91.7) * 9, y: Math.cos(i * 47.3) * 9, turn: (i * 37.77) % 360 }))
    expect(await linkFor({ ...examples[0].cell, items } as Cell, page)).toBeNull()
  })

  it('answers damaged links with a sentence, and never throws', async () => {
    const good = hashOf((await linkFor(first, page))!)
    const bad = ['', '#', '#cell=', '#cell=%%%', '#cell=<script>alert(1)</script>', good.slice(0, -20), good.slice(0, 30) + 'AAAA' + good.slice(34), '#cell=' + 'A'.repeat(3 * MAX_LINK)]
    for (const hash of bad) {
      const back = await readLink(hash)
      expect(back.ok, hash.slice(0, 30)).toBe(false)
      expect(!back.ok && back.message.length).toBeGreaterThan(20)
    }
  })

  it('stops unpacking a small link that would become a huge text', async () => {
    const bomb = await pack(' '.repeat(3_000_000))
    expect(bomb.length).toBeLessThan(2 * MAX_LINK)
    expect((await readLink(bomb)).ok).toBe(false)
  })

  it('checks every value, as for a file', async () => {
    const file = JSON.parse(writeCell(first))
    const wrong = [null, [], 7, { ...file, robot: { ...file.robot, model: 'constructor' } }, { ...file, items: [{ kind: '__proto__' }] }, { ...file, items: [{ ...file.items[0], x: 1e9 }] }, { ...file, items: 'all' }]
    for (const w of wrong) expect((await readLink(await pack(JSON.stringify(w)))).ok, JSON.stringify(w).slice(0, 60)).toBe(false)
    expect((await readLink(await pack('{"__proto__":{"seen":true},' + JSON.stringify(file).slice(1)))).ok).toBe(true)
    expect(({} as { seen?: boolean }).seen).toBeUndefined()
  })
})
