/** Collects what the report needs from the app and hands the finished PDF to the browser. */
import type { Cell } from '../cell/file.ts'
import { fileName } from '../cell/file.ts'
import { cameraMemory } from '../scene/memory.ts'
import { useLine } from '../state/line.ts'
import { usePlay } from '../state/play.ts'
import { costFor } from '../state/costed.ts'
import { prepare } from '../state/shifts.ts'
import { reportPage } from './page.ts'
import type { Photo } from './pdf.ts'

const jpegOf = (canvas: HTMLCanvasElement): Photo => {
  const raw = atob(canvas.toDataURL('image/jpeg', 0.9).split(',')[1])
  return { jpeg: Uint8Array.from(raw, (c) => c.charCodeAt(0)), w: canvas.width, h: canvas.height }
}

/** A text in the fonts of this computer, which know far more letters. */
function drawText(text: string, bold: boolean): Photo | null {
  const canvas = document.createElement('canvas')
  const pen = canvas.getContext('2d')
  if (!pen) return null
  const font = `${bold ? 700 : 400} 80px "Instrument Sans Variable", system-ui, sans-serif`
  pen.font = font
  canvas.width = Math.min(4000, Math.ceil(pen.measureText(text).width) + 8)
  canvas.height = 104
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.font = font
  pen.fillStyle = '#15181c'
  pen.fillText(text, 0, 80)
  return jpegOf(canvas)
}

/** `costed` says whether the cost is in it, when somebody typed one in. */
export async function makeReport(cell: Cell): Promise<{ bytes: Uint8Array; costed: boolean | null }> {
  const shot = cameraMemory.picture?.(1600, 700) ?? null
  const { kit, result, outdated } = useLine.getState()
  const cost = await costFor(cell)
  const play = usePlay.getState()
  const pdf = reportPage({
    cell, drawText, picture: shot && jpegOf(shot),
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    line: cell.line && !outdated ? result : null, many: cell.line && !outdated && kit ? prepare(kit) : null, cost,
    plan: play.outdated ? null : play.plan,
  })
  return { bytes: pdf.bytes(`${cell.name} - Robot Cell Studio`), costed: cost && cost !== 'unknown' }
}

export async function saveReport(cell: Cell): Promise<boolean | null> {
  const { bytes, costed } = await makeReport(cell)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName(cell.name).replace(/\.json$/, '.pdf') })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return costed
}
