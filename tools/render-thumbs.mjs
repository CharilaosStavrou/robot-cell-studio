/**
 * Renders public/thumbs/<id>.webp from the same GLB files the app uses.
 * Start `npm run dev` first. Needs Playwright with Chromium. Names after the command render only these.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { robots } from './robots.config.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const base = process.env.BASE_URL ?? 'http://localhost:5173'
mkdirSync('public/thumbs', { recursive: true })
const browser = await chromium.launch()
const only = process.argv.slice(2)
for (const { id, kind } of robots.filter((r) => (!r.kind || r.kind === 'humanoid') && (!only.length || only.includes(r.id)))) {
  // The gallery shows the picture of a humanoid itself, so it is larger. The arms turn there in 3D.
  const large = kind === 'humanoid'
  const page = await browser.newPage({ viewport: { width: 480, height: 480 }, deviceScaleFactor: large ? 2 : 1 })
  await page.goto(`${base}/?thumb=${id}`)
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
  const url = await page.evaluate((size) => {
    const from = document.querySelector('canvas')
    const to = Object.assign(document.createElement('canvas'), { width: size, height: size })
    to.getContext('2d').drawImage(from, 0, 0, size, size)
    return to.toDataURL('image/webp', 0.88)
  }, large ? 640 : 320)
  writeFileSync(`public/thumbs/${id}.webp`, Buffer.from(url.split(',')[1], 'base64'))
  console.log(id, url.length)
  await page.close()
}
await browser.close()
