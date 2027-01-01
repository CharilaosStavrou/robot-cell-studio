/**
 * A PDF with A4 pages: text, lines, shapes and photos. It is this small because the report
 * needs no more, and a library for it would be larger than the rest of the app's own code.
 * Places are in points from the upper left corner.
 */
export const PAGE = { w: 595.28, h: 841.89 }
export type Color = [number, number, number]

const same = (n: number, v: number) => new Array<number>(n).fill(v)
/** Widths of the letters from space to "~" in Helvetica, one of the fonts every PDF reader has, in thousandths. */
const PLAIN = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, ...same(10, 556), 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, ...same(10, 556), 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]
/** Signs that these fonts have at another place than Unicode. */
const EXTRA: Record<string, number> = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 }

function codeOf(c: string): number | null {
  const n = c.codePointAt(0)!
  if (n >= 0x20 && n <= 0x7e) return n
  if (n === 0xa0) return 0x20
  if (n > 0xa0 && n <= 0xff) return n
  return EXTRA[c] ?? null
}
/** Can the built-in fonts write this? Greek or Chinese names, for example, they cannot. */
export const writable = (text: string) => [...text].every((c) => codeOf(c) !== null)
const wide = (c: string, bold: boolean) => {
  // An accent does not change the width of its letter.
  const n = codeOf(c.normalize('NFD')[0]) ?? 0x6e
  return (bold ? BOLD : PLAIN)[n - 0x20] ?? 556
}
export const textWidth = (text: string, size: number, bold = false) => ([...text].reduce((sum, c) => sum + wide(c, bold), 0) * size) / 1000

/** Breaks a text into lines that are no wider than this. */
export function wrap(text: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/[ \n]+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && textWidth(next, size, bold) > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  return line ? [...lines, line] : lines
}

const n2 = (v: number) => String(Number(v.toFixed(2)))
export interface Photo { jpeg: Uint8Array; w: number; h: number }

export class Pdf {
  private ops: string[] = []
  /** The pages before the one that is drawn now. */
  private done: string[][] = []
  private photos: Photo[] = []

  /** Begins another page. */
  page() {
    this.done.push(this.ops)
    this.ops = []
  }
  private paint(color: Color, stroke = false) {
    this.ops.push(`${color.map((c) => n2(c / 255)).join(' ')} ${stroke ? 'RG' : 'rg'}`)
  }
  /** `y` is the line the letters stand on. */
  text(x: number, y: number, text: string, { size = 9, bold = false, color = [21, 24, 28] as Color, align = 'left' as 'left' | 'middle' | 'right', turn = 0 } = {}) {
    const width = textWidth(text, size, bold)
    const shift = align === 'left' ? 0 : align === 'right' ? width : width / 2
    const a = (turn * Math.PI) / 180
    const [c, s] = [Math.cos(a), Math.sin(a)]
    const bytes = [...text].map((ch) => (codeOf(ch) ?? 0x3f).toString(16).padStart(2, '0')).join('')
    this.paint(color)
    this.ops.push(`BT /F${bold ? 2 : 1} ${n2(size)} Tf ${[c, s, -s, c, x - shift * c, PAGE.h - y - shift * s].map((v) => Number(v.toFixed(4))).join(' ')} Tm <${bytes}> Tj ET`)
  }
  shape(points: readonly (readonly [number, number])[], { fill = null as Color | null, line = null as Color | null, width = 0.7, open = false, dash = '' } = {}) {
    if (fill) this.paint(fill)
    if (line) this.paint(line, true)
    this.ops.push(`${n2(width)} w [${dash}] 0 d`)
    points.forEach(([x, y], i) => this.ops.push(`${n2(x)} ${n2(PAGE.h - y)} ${i ? 'l' : 'm'}`))
    this.ops.push(open ? 'S' : fill && line ? 'b' : fill ? 'f' : 's')
  }
  rect(x: number, y: number, w: number, h: number, style: Parameters<Pdf['shape']>[1]) {
    this.shape([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], style)
  }
  circle(x: number, y: number, r: number, style: Parameters<Pdf['shape']>[1]) {
    this.shape(Array.from({ length: 72 }, (_, i): [number, number] => [x + r * Math.cos((i * Math.PI) / 36), y + r * Math.sin((i * Math.PI) / 36)]), style)
  }
  photo(photo: Photo, x: number, y: number, w: number, h: number) {
    this.photos.push(photo)
    this.ops.push(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(PAGE.h - y - h)} cm /P${this.photos.length} Do Q`)
  }

  bytes(title: string): Uint8Array {
    const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff)
    // UTF-16, so that any title is kept.
    const name = 'FEFF' + Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('')
    const [content, ...more] = [...this.done, this.ops].map((ops) => ops.join('\n'))
    const draw = (text: string) => [enc(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)]
    const pictures = this.photos.map((_, i) => `/P${i + 1} ${8 + i} 0 R`).join(' ')
    const sheet = (at: number) => [enc(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Contents ${at} 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> /XObject << ${pictures} >> >> >>`)]
    // The first page is object 3. Any other one comes after the pictures, each with what is drawn on it.
    const first = 8 + this.photos.length
    const font = (base: string) => [enc(`<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`)]
    const objects: Uint8Array[][] = [
      [enc('<< /Type /Catalog /Pages 2 0 R >>')],
      [enc(`<< /Type /Pages /Kids [${['3 0 R', ...more.map((_, i) => `${first + 2 * i} 0 R`)].join(' ')}] /Count ${1 + more.length} >>`)],
      sheet(4),
      draw(content),
      font('Helvetica'),
      font('Helvetica-Bold'),
      [enc(`<< /Title <${name}> /Producer (Robot Cell Studio) >>`)],
      ...this.photos.map(({ jpeg, w, h }) => [
        enc(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
        jpeg,
        enc('\nendstream'),
      ]),
      ...more.flatMap((text, i) => [sheet(first + 2 * i + 1), draw(text)]),
    ]
    const parts: Uint8Array[] = [enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')]
    let size = parts[0].length
    const add = (b: Uint8Array) => {
      parts.push(b)
      size += b.length
    }
    const at = objects.map((chunks, i) => {
      const start = size
      add(enc(`${i + 1} 0 obj\n`))
      chunks.forEach(add)
      add(enc('\nendobj\n'))
      return start
    })
    const table = size
    add(enc(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${table}\n%%EOF\n`))
    const out = new Uint8Array(size)
    let n = 0
    for (const p of parts) {
      out.set(p, n)
      n += p.length
    }
    return out
  }
}
