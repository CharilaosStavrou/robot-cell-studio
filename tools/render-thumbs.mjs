/**
 * Renders public/thumbs/<id>.webp from the same GLB files the app uses.
 * Start `npm run dev` first. Needs Playwright with Chromium.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { robots } from './robots.config.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const base = process.env.BASE_URL ?? 'http://localhost:5173'
mkdirSync('public/thumbs', { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 480, height: 480 } })
for (const { id } of robots.filter((r) => !r.kind)) {
  await page.goto(`${base}/?thumb=${id}`)
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
  const url = await page.evaluate(() => {
    const from = document.querySelector('canvas')
    const to = Object.assign(document.createElement('canvas'), { width: 320, height: 320 })
    to.getContext('2d').drawImage(from, 0, 0, 320, 320)
    return to.toDataURL('image/webp', 0.88)
  })
  writeFileSync(`public/thumbs/${id}.webp`, Buffer.from(url.split(',')[1], 'base64'))
  console.log(id, url.length)
}
await browser.close()
