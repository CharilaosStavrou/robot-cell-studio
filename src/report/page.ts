/** What stands on the one page of the report, and where. It knows nothing of the browser. */
import type { Cell } from '../cell/file.ts'
import { humanoidOf, isHumanoid, itemName, toCell, weightOf } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { STAND_RADIUS } from '../cell/check.ts'
import { checkPart, percent } from '../cell/load.ts'
import { SHIFTS, breaks } from '../cell/faults.ts'
import { neckText, percents, stateWords } from '../cell/lineWords.ts'
import type { Shares, State } from '../cell/production.ts'
import type { Plan } from '../cell/planner.ts'
import type { Result } from '../cell/runLine.ts'
import { ASSUMED } from '../cell/track.ts'
import { SOLE, printsOf } from '../cell/walker.ts'
import { powerOf } from '../cell/line.ts'
import { chargeSeconds } from '../cell/power.ts'
import { SUCTION, catalog, mirSpecs } from '../robots/catalog.ts'
import { HONEST, TURN_SPEED, WALK_SPEED, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import { armModel } from '../robots/models.ts'
import { GREY, HAIR, INK, LEFT, RIGHT, faultsText, foot } from './parts.ts'
import { Pdf, textWidth, wrap, writable } from './pdf.ts'
import type { Color, Photo } from './pdf.ts'
import { costPage } from './costPage.ts'
import type { CostInput } from './costPage.ts'
import type { Many } from '../cell/many.ts'
import { oeeOf } from '../cell/oee.ts'
import { workOf } from '../cell/split.ts'

export interface ReportInput {
  cell: Cell
  /** The 3D view, or null where there is none. */
  picture: Photo | null
  date: string
  line: Result | null
  /** The average of many shifts, when something in the line can break down. */
  many?: Many | null
  /** A page about the cost, or 'unknown' when prices are typed in but the two robots were not compared yet. */
  cost?: CostInput | 'unknown' | null
  plan: Plan | null
  /** Draws a text that the fonts of the page do not have. */
  drawText: (text: string, bold: boolean) => Photo | null
}

const BLUE: Color = [47, 98, 240]
const mm = (m: number) => `${Math.round(m * 1000)}`

export function reportPage({ cell, picture, date, line, plan, drawText, many = null, cost = null }: ReportInput): Pdf {
  const pdf = new Pdf()
  const { robot, items } = cell
  const name = catalog[robot.model].name

  // Head
  if (writable(cell.name)) {
    let size = 20
    while (textWidth(cell.name, size, true) > 380 && size > 9) size--
    pdf.text(LEFT, 54, cell.name, { size, bold: true })
  } else {
    const drawn = drawText(cell.name, true)
    if (drawn) {
      const h = Math.min(26, (380 * drawn.h) / drawn.w)
      pdf.photo(drawn, LEFT, 60 - h, (h * drawn.w) / drawn.h, h)
    } else pdf.text(LEFT, 54, 'Robot cell', { size: 20, bold: true })
  }
  pdf.text(RIGHT, 46, 'Robot Cell Studio', { size: 9, bold: true, align: 'right' })
  pdf.text(RIGHT, 58, date, { size: 9, color: GREY, align: 'right' })

  // Picture
  const wide = RIGHT - LEFT
  let y = 74
  if (picture) {
    const h = Math.min(236, (wide * picture.h) / picture.w)
    pdf.photo(picture, LEFT, y, wide, h)
    y += h + 24
  } else y += 14

  // Layout on the left, results on the right
  const middle = LEFT + 285
  const top = y
  heading(pdf, LEFT, top, 'Layout, in millimetres')
  drawLayout(pdf, cell, line ? null : plan, { x: LEFT, y: top + 10, w: 262, h: 214 })
  heading(pdf, middle, top, 'Results, estimated')
  let r = top + 18
  const fact = (label: string, value: string) => {
    pdf.text(middle, r, label, { color: GREY })
    // A long value gets small letters instead of running into its label.
    const room = RIGHT - middle - textWidth(label, 9) - 8
    const long = textWidth(value, 9, true) > room
    pdf.text(RIGHT, r, value, { bold: !long, size: long ? Math.min(8, (8 * room) / textWidth(value, 8)) : 9, align: 'right' })
    pdf.shape([[middle, r + 4.5], [RIGHT, r + 4.5]], { line: HAIR, width: 0.5, open: true })
    r += 15.5
  }
  const say = (text: string, color = GREY) => {
    for (const l of wrap(text, 8.5, RIGHT - middle)) {
      pdf.text(middle, r, l, { size: 8.5, color })
      r += 10.8
    }
  }
  fact('Robot arm', name)
  const me = humanoidOf(items)
  const walker = line ? undefined : plan?.walker
  /** The humanoid, when it does the line. */
  const doer = line?.line.by ? me : undefined
  const carried = (walker?.jobs ?? []).flatMap((j) => j.plan.box ?? [])
  if (me) fact('Humanoid', `${humanoidCatalog[me.kind].maker} ${humanoidCatalog[me.kind].name}`)
  // Each robot is held against its own limit.
  const own = plan?.walker ? new Set(plan.steps.flatMap((s) => (s.kind === 'lift' ? plan.loads[s.move].id : []))) : null
  const parts = line ? [line.line.part] : plan ? plan.loads.filter((l) => !own || own.has(l.id)).map((l) => items.find((i) => i.id === l.id)!).filter(Boolean) : items.filter((i) => i.kind === 'box')
  const heavy = [...parts].sort((a, b) => weightOf(b) - weightOf(a))[0]
  if (heavy && !doer) {
    const { load, payload, share } = checkPart(heavy, robot.model, robot.gripper, robot.hand)
    fact('Heaviest part, with gripper', payload === null ? `${load.toFixed(1)} kg, payload not verified` : `${load.toFixed(1)} of ${payload} kg (${percent(share!)})`)
  }
  if (me && (carried.length || doer)) {
    const most = Math.max(...(doer ? [line!.line.part.weight] : carried.map(weightOf)))
    const { payload } = humanoidSpecs[me.kind]
    fact(`Heaviest box, ${itemName(me)}`, `${most.toFixed(1)} of ${payload.value} kg (${percent(most / payload.value)})`)
  }
  if (line) {
    const { outcome } = line
    const { hours } = line.line
    const boxes = many ? many.boxes : outcome.parts
    const cycle = many ? (many.boxes ? (hours * 3600) / many.boxes : null) : outcome.cycle
    fact('Parts per hour', (boxes / hours).toFixed(1))
    fact(`Parts in ${Number(hours.toFixed(1))} h`, String(Math.round(boxes)))
    if (many) fact(`8 of 10 of the ${SHIFTS} shifts`, `${many.low} to ${many.high} parts`)
    fact('Cycle time', cycle ? `${cycle.toFixed(1)} s` : 'no part finished')
    const times = many?.times ?? line.times
    const p1 = (v: number) => `${(v * 100).toFixed(1)}%`
    const { oee } = oeeOf(times)
    fact(`OEE of ${doer ? itemName(doer) : (catalog[robot.model].short ?? name)}`, p1(oee))
    if (many) fact('Lost to breakdowns', `${(times.lost.down / 60).toFixed(1)} min in a shift`)
    const row = (who: string, shares: Shares) => {
      const p = percents(shares)
      fact(who, (Object.keys(p) as State[]).filter((k) => p[k]).map((k) => `${stateWords[k].toLowerCase()} ${p[k]}%`).join(', '))
    }
    // How long each one works and waits is known for one shift only, and not for the average.
    if (!many) row(doer ? itemName(doer) : (catalog[robot.model].short ?? name), outcome.arm)
    if (doer && line.duty) {
      fact('Stops for the battery', line.duty.stopped !== null ? 'no station in the cell' : many ? `${Number(many.stops.toFixed(1))}, ${(times.lost.battery / 60).toFixed(1)} min in all` : `${line.duty.stops}, ${(line.duty.lost / 60).toFixed(1)} min in all`)
      fact('Walking and turning, assumed', `${doer.pace ?? WALK_SPEED.usual} m/s, ${TURN_SPEED}°/s`)
    }
    if (!many && outcome.machine) row('Machine', outcome.machine)
    if (!many && outcome.mobile) row('MiR250', outcome.mobile)
    if (!many && line.battery) fact('MiR250 battery, lowest', `${Math.round(line.battery.lowest * 100)}%`)
    r += 3
    const mean = many ? { ...line, outcome: { ...outcome, cycle, arm: { ...outcome.arm, working: workOf(many.split) } } } : line
    say(neckText(mean, doer ? itemName(doer) : name)[0], INK)
  } else if (plan) {
    fact(plan.mir || walker ? 'Total time' : 'Cycle time', `${plan.seconds.toFixed(1)} s`)
    fact('Parts moved', String(plan.loads.length))
    if (plan.loads.length && !walker) fact('Parts per hour, if repeated', ((plan.loads.length * 3600) / plan.seconds).toFixed(0))
    if (me && walker) {
      fact(`Carried by ${itemName(me)}`, String(carried.length))
      fact('Walking and turning, assumed', `${walker.speed} m/s, ${TURN_SPEED}°/s`)
      if (carried.length < plan.loads.length) fact('Waiting', `arm ${walker.waits.arm.toFixed(1)} s, ${itemName(me)} ${walker.waits.walker.toFixed(1)} s`)
    } else if (plan.mir) fact('Waiting', `arm ${plan.mir.waits.arm.toFixed(1)} s, MiR250 ${plan.mir.waits.mir.toFixed(1)} s`)
  } else {
    r += 2
    say('No task has been planned in this cell, so there are no times.')
  }

  // List of what stands where
  y = Math.max(top + 256, r + 14)
  heading(pdf, LEFT, y, 'What stands where')
  const boxes = items.filter((i) => i.kind === 'box')
  const things = items.filter((i) => i.kind !== 'box')
  const columns = [0, 92, 176, 226]
  const half = (RIGHT - LEFT + 18) / 2
  const rows = [
    [`${name}`, `stand 500 high`, `${mm(robot.x)}, ${mm(robot.y)}`, `${Math.round(robot.turn)}°`],
    ...things.map((i) => [itemName(i), i.size.map(mm).join(' × '), `${mm(i.x)}, ${mm(i.y)}`, `${Math.round(i.turn)}°`]),
  ]
  const room = 9
  const shown = rows.slice(0, rows.length > room * 2 ? room * 2 - 1 : room * 2)
  const tall = Math.min(room, Math.max(Math.ceil(shown.length / 2), 1))
  shown.forEach((cells, n) => {
    const x = LEFT + (n < tall ? 0 : half)
    const at = y + 27 + (n % tall) * 12
    cells.forEach((c, k) => pdf.text(x + columns[k], at, c, { size: 8, bold: k === 0 }))
  })
  for (const x of shown.length > tall ? [LEFT, LEFT + half] : [LEFT]) ['', 'Size', 'Place x, y', 'Turn'].forEach((c, k) => c && pdf.text(x + columns[k], y + 15, c, { size: 7.5, color: GREY }))
  y += 27 + tall * 12
  const rest = [
    boxes.length ? `${boxes.length} ${boxes.length === 1 ? 'part or box' : 'parts and boxes'}` : '',
    rows.length > shown.length ? `${rows.length - shown.length} more objects` : '',
  ].filter(Boolean)
  if (rest.length) {
    pdf.text(LEFT, y, `Also in the cell: ${rest.join(' and ')}.`, { size: 8, color: GREY })
    y += 12
  }

  // Assumptions
  y += 12
  heading(pdf, LEFT, y, 'What was assumed')
  y += 14
  const mobile = items.some((i) => i.kind === 'mir') && Boolean(cell.route || line?.battery)
  const notes = [
    `Payload and joint speeds are rated values from the maker's data sheet. Joints take ${ASSUMED.rampUp} s to reach full speed, and the tool moves at up to ${ASSUMED.travel} m/s, or ${ASSUMED.near} m/s close to a part. These three values are assumed.`,
    'The load check compares weights only. The centre of gravity, speed and acceleration also matter, so check the payload diagram of the maker.',
    ...(line
      ? [
          breaks(line.line.faults)
            ? `The numbers are averages of ${SHIFTS} shifts with breakdowns that were drawn by chance (series ${line.line.faults.seed}). ${faultsText(line.line.faults)} These are assumptions that were set in the app. Breaks and missing parts are left out, and the door and process times are the values set in the app.`
            : 'Every shift runs without breakdowns, breaks or missing parts. The door and process times are the values set in the app.',
        ]
      : []),
    ...(mobile ? [`The MiR250 drives at up to ${mirSpecs.speed.value} m/s (data sheet). Its acceleration, and the speed at which it docks, are assumed.`] : []),
    ...(doer
      ? [
          `${itemName(doer)}: the battery lasts ${humanoidSpecs[doer.kind].battery.value} h (${humanoidCatalog[doer.kind].maker}). It is assumed to go down evenly with time. The walking speed, the turning speed of ${TURN_SPEED} degrees per second, the time for a swap (${powerOf(line!.line).swap} s) and for charging (${(chargeSeconds(doer.kind, powerOf(line!.line)) / 3600).toFixed(1)} h) are assumed too.`,
          `The centre of mass is above the feet while it stands and lifts. ${HONEST.walk} ${HONEST.grip}`,
        ]
      : []),
    ...(robot.hand && !doer ? [`The vacuum gripper is a generic one with the numbers of the OnRobot VG10. ${SUCTION}`] : []),
    ...(me && walker
      ? [
          `${itemName(me)}: up to ${humanoidSpecs[me.kind].payload.value} kg (${humanoidCatalog[me.kind].maker})${me.kind === 'g1' ? ', the value for the arm, not doubled for two hands' : ''}. The walking speed of ${walker.speed} m/s${walker.speed === WALK_SPEED.usual ? '' : ', set in the app'}, the turning speed of ${TURN_SPEED} degrees per second and the time for bending and gripping are assumed.`,
          `The centre of mass is above the feet while it stands and lifts. ${HONEST.walk} ${HONEST.grip}`,
        ]
      : []),
    'Collisions are checked with simplified shapes. People are not simulated.',
    ...(line ? ['OEE is availability × performance × quality. It compares a robot with its own best, not with another robot.'] : []),
    ...(cost === 'unknown' ? ['Prices are typed in for this cell, but the cost is not in this report: both robots have to be planned first. Open "Compare robots" in the app once, and make the report again.'] : []),
  ]
  for (const n of notes) {
    wrap(n, 8, wide - 10).forEach((l, i) => {
      if (!i) pdf.text(LEFT, y, '•', { size: 8 })
      pdf.text(LEFT + 10, y, l, { size: 8 })
      y += 10
    })
    y += 2
  }

  foot(pdf, 'All times are estimates. This is not a safety assessment.')
  if (cost && cost !== 'unknown') costPage(pdf, cost, date)
  return pdf
}

const heading = (pdf: Pdf, x: number, y: number, text: string) => pdf.text(x, y, text, { size: 11, bold: true })

/** The cell from above, with the size of everything together and the reach of the arm. */
function drawLayout(pdf: Pdf, { items, robot, route }: Cell, plan: Plan | null, box: { x: number; y: number; w: number; h: number }) {
  const corner = (i: Item) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => toCell(i, (a * i.size[0]) / 2, (b * i.size[1]) / 2))
  const way = [...(items.filter((i) => i.kind === 'mir').map((i): [number, number] => [i.x, i.y])), ...(route?.points ?? []).map((p): [number, number] => [p.x, p.y])]
  const steps = plan?.walker ? printsOf(plan.walker) : null
  const one = plan?.walker?.jobs.length === 1
  const all = [...(steps?.line ?? []), ...items.flatMap(corner), [robot.x - STAND_RADIUS, robot.y - STAND_RADIUS], [robot.x + STAND_RADIUS, robot.y + STAND_RADIUS], ...way]
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))]
  const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))]
  // Room for the two dimension lines on the left and below.
  const [w, h] = [box.w - 26, box.h - 24]
  const k = Math.min(w / (x1 - x0), h / (y1 - y0))
  const [ox, oy] = [box.x + 24 + (w - (x1 - x0) * k) / 2, box.y + 4 + (h - (y1 - y0) * k) / 2]
  const at = ([x, y]: readonly number[]): [number, number] => [ox + (x - x0) * k, oy + (y1 - y) * k]
  const paint: Record<Item['kind'], Color> = { table: [238, 240, 242], conveyor: [226, 230, 234], pallet: [240, 226, 200], box: [214, 190, 156], fence: [240, 190, 60], cnc: [222, 226, 230], mir: [110, 118, 126], apollo: [198, 206, 214], g1: [198, 206, 214], battery: [214, 224, 232] }
  if (route?.points.length) pdf.shape(way.map(at), { line: BLUE, width: 1, open: true, dash: '4 3' })
  for (const i of [...items].sort((a, b) => a.z - b.z)) pdf.shape(corner(i).map(at), { fill: paint[i.kind], line: INK, width: 0.6 })
  if (steps) {
    const [long, wide] = SOLE[plan!.walker!.robot]
    pdf.shape(steps.line.map(at), { line: BLUE, width: 0.5, open: true })
    // The footsteps of many boxes would cover each other, so then the line has to do.
    for (const { x, y, a } of one ? steps.prints : []) {
      const foot = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + (Math.cos(a) * u * long - Math.sin(a) * v * wide) / 2, y + (Math.sin(a) * u * long + Math.cos(a) * v * wide) / 2])
      pdf.shape(foot.map(at), { line: BLUE, width: 0.4 })
    }
  }
  const [rx, ry] = at([robot.x, robot.y])
  pdf.circle(rx, ry, STAND_RADIUS * k, { fill: [255, 255, 255], line: INK, width: 0.9 })
  pdf.circle(rx, ry, 1.6, { fill: BLUE })
  // The circle of the reach is cut where the drawing ends.
  const reach = armModel(robot.model, robot.gripper, robot.hand).reach.radius
  let run: [number, number][] = []
  const flush = () => {
    if (run.length > 1) pdf.shape(run, { line: BLUE, width: 0.7, open: true, dash: '2 2' })
    run = []
  }
  for (let a = 0; a <= 180; a++) {
    const p = at([robot.x + reach * Math.cos((a * Math.PI) / 90), robot.y + reach * Math.sin((a * Math.PI) / 90)])
    if (p[0] < box.x + 20 || p[0] > box.x + box.w || p[1] < box.y || p[1] > box.y + box.h - 18) flush()
    else run.push(p)
  }
  flush()
  for (const i of items) {
    if (i.kind === 'box' || i.kind === 'fence') continue
    const [cx, cy] = at([i.x, i.y])
    const label = itemName(i)
    const own = corner(i).map(at)
    const [x0, x1, y0] = [Math.min(...own.map((p) => p[0])), Math.max(...own.map((p) => p[0])), Math.min(...own.map((p) => p[1]))]
    const inside = !isHumanoid(i.kind) && textWidth(label, 6.5) < x1 - x0 - 2
    pdf.text(cx, inside ? cy + 2.3 : y0 - 2.5, label, { size: 6.5, align: 'middle', color: inside && i.kind === 'mir' ? [255, 255, 255] : INK })
  }
  pdf.text(box.x, box.y + box.h + 9, `Dashed circle: reach of the arm with gripper, ${mm(reach)}.${route?.points.length ? ' Dashed line: path of the MiR250.' : ''}${steps ? ` Thin line: way of the humanoid.${one ? ' Small shapes: footsteps.' : ''}` : ''}`, { size: 7, color: GREY })
  // Dimensions of everything together.
  const [a, b] = [at([x0, y0]), at([x1, y1])]
  const [below, left] = [a[1] + 11, a[0] - 11]
  const tick = (x: number, y: number) => pdf.shape([[x - 2.2, y + 2.2], [x + 2.2, y - 2.2]], { line: INK, width: 0.9, open: true })
  pdf.shape([[a[0], below], [b[0], below]], { line: GREY, width: 0.5, open: true })
  pdf.shape([[left, a[1]], [left, b[1]]], { line: GREY, width: 0.5, open: true })
  for (const [x, y] of [[a[0], below], [b[0], below], [left, a[1]], [left, b[1]]]) tick(x, y)
  pdf.text((a[0] + b[0]) / 2, below + 9, mm(x1 - x0), { size: 7.5, align: 'middle' })
  pdf.text(left - 3.5, (a[1] + b[1]) / 2, mm(y1 - y0), { size: 7.5, align: 'middle', turn: 90 })
}
