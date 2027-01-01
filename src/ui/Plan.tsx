/** The 2D top view: a drawing in SVG, sharp at any zoom, where everything can be edited too. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { ROBOT, STAND_RADIUS } from '../cell/check.ts'
import { rectOf } from '../cell/place.ts'
import { markersOf } from '../cell/dock.ts'
import { CNC, HOOD, TABLE, isHumanoid, itemName, surfaces, toCell, toItem } from '../cell/items.ts'
import { SOLE, printsOf, stepsOf } from '../cell/walker.ts'
import type { Walker } from '../cell/walker.ts'
import { placedPart } from '../cell/fit.ts'
import type { Item } from '../cell/items.ts'
import { markOf } from '../cell/marks.ts'
import { downReach, outline } from '../cell/reach.ts'
import { armSolids } from '../collision/arm.ts'
import { GRIPPER_CLOSED, armModel, models } from '../robots/models.ts'
import { addPointAt, installViewport, pointAt, startDrag, startMiddle, startPoint, startTurn } from '../scene/drag.ts'
import { lineBase } from '../cell/line.ts'
import type { Line } from '../cell/line.ts'
import type { Place } from '../cell/check.ts'
import { useBlocker } from '../state/line.ts'
import { stopWords } from '../cell/route.ts'
import { middles, useWay } from '../state/way.ts'
import { MAX_SCALE, MIN_SCALE, bounds, pictureShift, usePlan } from '../scene/plan.ts'
import { itemsAfter } from '../cell/job.ts'
import { toDeg } from '../kinematics/math.ts'
import { useCell, useProblems } from '../state/cell.ts'
import { isPlaying, useFrameNow, usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'

type Px = [number, number]
const mm = (m: number) => `${Math.round(m * 1000)}`

export function Plan() {
  const view = useCell((s) => s.view)
  const shown = usePlan((s) => s.shown)
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState<Px>([0, 0])
  useLayoutEffect(() => {
    const box = svg.current!.parentElement!
    const measure = () => setSize([box.clientWidth, box.clientHeight])
    const watch = new ResizeObserver(measure)
    watch.observe(box)
    measure()
    return () => watch.disconnect()
  }, [])
  const active = view === '2d'

  useEffect(() => {
    if (!active) return
    return installViewport({
      toPlane(clientX, clientY) {
        const r = svg.current!.getBoundingClientRect()
        const p = usePlan.getState()
        const [cx, cy] = middle(r.width, r.height)
        return [p.x + (clientX - r.left - cx) / p.scale, p.y - (clientY - r.top - cy) / p.scale]
      },
      pull: () => Math.min(0.08, Math.max(0.006, 9 / usePlan.getState().scale)),
    })
  }, [active])
  usePanAndZoom(svg, active)

  return (
    <svg
      ref={svg}
      className="plan"
      data-shown={shown}
      aria-hidden={!shown}
      role="img"
      aria-label="Top view of the cell with dimensions in millimetres"
      onPointerDown={(e) => e.target === e.currentTarget && e.pointerType !== 'touch' && useCell.getState().set({ selected: null })}
    >
      {(shown || active) && size[0] > 0 && <Drawing size={size} />}
    </svg>
  )
}

const middle = (width: number, height: number): Px => {
  const [dx, dy] = pictureShift(width, height)
  return [width / 2 - dx, height / 2 - dy]
}

function zoomAt(svg: SVGSVGElement, clientX: number, clientY: number, factor: number) {
  const r = svg.getBoundingClientRect()
  const { x, y, scale } = usePlan.getState()
  const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor))
  const [cx, cy] = middle(r.width, r.height)
  const [px, py] = [clientX - r.left - cx, clientY - r.top - cy]
  // The point under the pointer stays where it is.
  usePlan.setState({ scale: next, x: x + px / scale - px / next, y: y - py / scale + py / next })
}

function usePanAndZoom(ref: React.RefObject<SVGSVGElement | null>, active: boolean) {
  useEffect(() => {
    const svg = ref.current
    if (!svg || !active) return
    const fingers = new Map<number, Px>()
    /** Where a press began that may still be a click. */
    let tap: Px | null = null
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomAt(svg, e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)))
    }
    const down = (e: PointerEvent) => {
      if (e.defaultPrevented || !svg.contains(e.target as Node)) return // an item took it
      tap = fingers.size === 0 ? [e.clientX, e.clientY] : null
      fingers.set(e.pointerId, [e.clientX, e.clientY])
      svg.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      const before = fingers.get(e.pointerId)
      if (!before) return
      const now: Px = [e.clientX, e.clientY]
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1]
      const share = other ? 0.5 : 1 // with two fingers, the point between them leads
      const { x, y, scale } = usePlan.getState()
      usePlan.setState({ x: x - ((now[0] - before[0]) * share) / scale, y: y + ((now[1] - before[1]) * share) / scale })
      if (other) {
        const span = (p: Px) => Math.max(20, Math.hypot(p[0] - other[0], p[1] - other[1]))
        zoomAt(svg, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2, span(now) / span(before))
      }
      fingers.set(e.pointerId, now)
    }
    const up = (e: PointerEvent) => {
      const known = fingers.delete(e.pointerId)
      if (!known || !tap || e.type !== 'pointerup' || Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) > 6) return
      const at = useCell.getState().picking === 'path' && pointAt(e.clientX, e.clientY)
      if (at) addPointAt(...at)
    }
    svg.addEventListener('wheel', wheel, { passive: false })
    // On the window, so that the items get the press first.
    window.addEventListener('pointerdown', down)
    svg.addEventListener('pointermove', move)
    svg.addEventListener('pointerup', up)
    svg.addEventListener('pointercancel', up)
    return () => {
      svg.removeEventListener('wheel', wheel)
      window.removeEventListener('pointerdown', down)
      svg.removeEventListener('pointermove', move)
      svg.removeEventListener('pointerup', up)
      svg.removeEventListener('pointercancel', up)
    }
  }, [ref, active])
}

function Drawing({ size }: { size: Px }) {
  const view = usePlan()
  const { scale } = view
  const cell = useCell()
  const { place, guides, moving, fitOpen, task, teachOpen, job, draft } = cell
  // While the task plays, the parts are where it has put them.
  const frame = useFrameNow()
  const production = useCell((s) => s.teachOpen && s.teachTab === 'line')
  const plan = usePlay((s) => (s.outdated || production ? null : s.plan))
  const blocker = useBlocker()
  const selected = frame ? null : cell.selected
  const line = useCell((s) => s.line)
  const items = frame
    ? frame.items.map((i) => {
        const held = i.id === frame.held?.id ? frame.held : i.id === frame.carried?.id ? frame.carried : null
        if (!held) return i
        const { pos, quat } = held
        const turn = toDeg(2 * Math.atan2(quat[2], quat[3]))
        return { ...i, x: pos[0], y: pos[1], z: pos[2], turn }
      })
    : production && line
      ? withLine(line, cell.items, place)
      : cell.items
  const robot = useStudio((s) => s.robotId)
  const gripper = useStudio((s) => s.gripper)
  const hand = useStudio((s) => s.hand)
  const found = useProblems()
  const links = frame ? new Set<number>() : found.links
  const bad = frame ? new Set<string>() : new Set([...found.bad, ...(teachOpen && blocker ? [blocker] : [])])
  const reach = useStudio((s) => armModel(s.robotId, s.gripper, s.hand).reach.radius)
  const [cx, cy] = middle(...size)
  const px = (x: number, y: number): Px => [cx + (x - view.x) * scale, cy - (y - view.y) * scale]
  const sorted = [...items].sort((a, b) => a.z - b.z)
  const chosen = items.find((i) => i.id === selected)
  const [part, to] = [task?.part, task?.to].map((id) => (fitOpen ? items.find((i) => i.id === id) : undefined))
  const goal = part && to && placedPart(part, to, task!.x, task!.y)
  const all = bounds(cell.items, place, STAND_RADIUS)
  const [left, top] = px(all.x0, all.y1)
  const [right, bottom] = px(all.x1, all.y0)
  return (
    <>
      <Grid size={size} origin={px(0, 0)} scale={scale} />
      <circle className="plan-reach-area" cx={px(place.x, place.y)[0]} cy={px(place.x, place.y)[1]} r={reach * scale} />
      {sorted.map((item) => (
        <g
          key={item.id}
          className="plan-item"
          data-bad={bad.has(item.id)}
          data-selected={item.id === selected}
          transform={`translate(${px(item.x, item.y).join()}) rotate(${-item.turn})`}
          onPointerDown={(e) => press(e, item.id)}
        >
          <Symbol item={item} k={scale} />
        </g>
      ))}
      <RouteLines px={px} scale={scale} />
      {teachOpen && plan?.walker && <Footsteps walker={plan.walker} px={px} scale={scale} />}
      <Arm at={px(place.x, place.y)} scale={scale} standBad={bad.has(ROBOT)} links={links} />
      {sorted.map((item) => {
        // On the machine, the name stands on the back, clear of the parts inside.
        const [lx, ly] = px(...(item.kind === 'cnc' && item.turn % 180 === 0 ? toCell(item, 0, item.size[1] / 2 - CNC.back / 2) : ([item.x, item.y] as const)))
        if (item.kind === 'fence' || item.kind === 'box') return null
        // The numbers of the parts stand there while a task is taught.
        if (item.kind === 'mir' && teachOpen && items.some((i) => i.id !== item.id && job.moves.some((m) => m.to === item.id && m.part === i.id))) return null
        // The parts it carries and the point where the arm works do in production.
        if (item.kind === 'mir' && production) return null
        const name = itemName(item)
        // Under it, because its body is too small for a name.
        if (isHumanoid(item.kind)) {
          return (
            <text key={item.id} className="plan-name" x={lx} y={ly + rectOf(item).half[1] * scale + 16}>
              {name}
            </text>
          )
        }
        const { half } = rectOf(item)
        const [w, h] = [half[0] * 2 * scale, half[1] * 2 * scale]
        const length = name.length * 6.8
        // Along the longer side when the name is wider than the object.
        const upright = w < length && h > w
        return (upright ? h : w) > length * 0.9 ? (
          <text key={item.id} className="plan-name" transform={`translate(${lx},${ly})${upright ? ' rotate(-90)' : ''}`} y={4}>
            {name}
          </text>
        ) : null
      })}
      {!(production && frame) && <ReachCircles at={px(place.x, place.y)} scale={scale} level={chosen ? topOf(chosen) : 0.75} />}
      {guides.map((g) => {
        const [a, b] = g.axis === 'x' ? [px(g.at, g.from), px(g.at, g.to)] : [px(g.from, g.at), px(g.to, g.at)]
        const pad = 14
        return g.axis === 'x' ? (
          <line key="x" className="plan-guide" x1={a[0]} y1={a[1] + pad} x2={b[0]} y2={b[1] - pad} />
        ) : (
          <line key="y" className="plan-guide" x1={a[0] - pad} y1={a[1]} x2={b[0] + pad} y2={b[1]} />
        )
      })}
      {items.length > 0 && (
        <g className="plan-dims">
          <Dim a={[left, bottom]} b={[right, bottom]} side={48} text={mm(all.x1 - all.x0)} />
          <Dim a={[left, top]} b={[left, bottom]} side={48} text={mm(all.y1 - all.y0)} />
        </g>
      )}
      {!(production && frame) &&
        items.map((item) => {
          const mark = markOf(item, items, job.moves, cell.doer, robot, gripper, hand)
          if (!mark || item.id === selected) return null
          const [x, y] = px(item.x, item.y)
          return (
            <text key={item.id} className="plan-mark" x={x} y={y - rectOf(item).half[1] * scale - 7}>
              {mark}
            </text>
          )
        })}
      {part && goal && (
        <g className="plan-goal" pointerEvents="none">
          <path d={`M${px(part.x, part.y).join(' ')}L${px(goal.x, goal.y).join(' ')}`} />
          <Outline item={part} px={px} />
          <Outline item={goal} px={px} />
        </g>
      )}
      {teachOpen && !production && !frame && (
        <g className="plan-goal" pointerEvents="none">
          {job.moves.map((m, i) => {
            const at = itemsAfter(items, job.moves, i + 1).find((o) => o.id === m.part)
            if (!at) return null
            const [x, y] = px(at.x, at.y)
            return (
              <g key={i}>
                <Outline item={at} px={px} />
                <text x={x} y={y + 4}>
                  {i + 1}
                </text>
              </g>
            )
          })}
          {items.filter((i) => i.id === draft).map((i) => (
            <Outline key={i.id} item={i} px={px} />
          ))}
        </g>
      )}
      {teachOpen && plan && (
        <g className="plan-path" pointerEvents="none">
          <polyline points={plan.steps.flatMap((s) => s.path.map((p) => px(p[0], p[1]).map((v) => v.toFixed(1)).join())).join(' ')} />
          {frame && <polyline className="plan-path-now" points={plan.steps[frame.step].path.map((p) => px(p[0], p[1]).map((v) => v.toFixed(1)).join()).join(' ')} />}
        </g>
      )}
      <RoutePoints px={px} />
      {chosen && <Selected item={chosen} px={px} scale={scale} busy={moving !== null} />}
      {selected === ROBOT && <TurnKnob id={ROBOT} at={px(place.x, place.y)} turn={place.turn} radius={STAND_RADIUS * scale + 30} />}
    </>
  )
}

/** Outside a run, the machine and the belts show what they are used for; the boxes stay where they are. */
const withLine = (line: Line, items: Item[], place: Place): Item[] => {
  const dressed = new Map(lineBase(line, items, place).map((i) => [i.id, i]))
  return items.map((i) => dressed.get(i.id) ?? i)
}

type ToPx = (x: number, y: number) => Px

/**
 * Where the humanoid walks: a thin line for the whole task, and the footsteps only for one box. That
 * is the one it is busy with while the task plays, and else the one that is selected in the plan
 * or opened in the list. The feet that are down at the moment stand out.
 */
function Footsteps({ walker, px, scale }: { walker: Walker; px: ToPx; scale: number }) {
  const { prints, line } = useMemo(() => printsOf(walker), [walker])
  const time = usePlay((s) => (s.mode === 'off' ? null : s.time))
  const now = useFrameNow()?.walker?.job
  const selected = useCell((s) => s.selected)
  const row = useCell((s) => s.row)
  const jobs = walker.jobs.filter((j, i) => (now === undefined ? j.plan.box && (j.plan.box.id === selected || j.move === row) : i === now))
  const [long, wide] = SOLE[walker.robot].map((v) => v * scale)
  return (
    <g className="plan-steps" pointerEvents="none">
      <polyline points={dots(line, px)} />
      {jobs.flatMap((j) => stepsOf(prints, j)).map((p, i) => (
        <rect
          key={i}
          data-now={time !== null && time >= p.from && time <= p.to}
          data-done={time !== null && time > p.to}
          x={-long / 2}
          y={-wide / 2}
          width={long}
          height={wide}
          rx={wide * 0.45}
          transform={`translate(${px(p.x, p.y).map((v) => v.toFixed(1)).join()}) rotate(${((-p.a * 180) / Math.PI).toFixed(1)})`}
        />
      ))}
    </g>
  )
}
const dots = (line: [number, number][], px: ToPx) => line.map((p) => px(...p).map((v) => v.toFixed(1)).join()).join(' ')

/** The path of the mobile robot: a lane as wide as it is, and the line it follows. */
function RouteLines({ px, scale }: { px: ToPx; scale: number }) {
  const way = useWay()
  const items = useCell((s) => s.items)
  const off = usePlay((s) => s.mode === 'off')
  if (!way || way.line.length < 2) return null
  return (
    <g className="plan-route" pointerEvents="none">
      <polyline className="plan-lane" points={dots(way.line, px)} strokeWidth={way.mir.size[1] * scale} />
      {markersOf(way.nodes, way.mir, items).map((o) => (
        <rect key={o.id} className="plan-marker" x={-o.size[0] * scale * 0.8} y={(-o.size[1] / 2) * scale} width={Math.max(4, o.size[0] * scale * 1.6)} height={o.size[1] * scale} transform={`translate(${px(o.x, o.y).join()}) rotate(${-o.turn})`} />
      ))}
      <polyline className="plan-way" data-planned={way.planned} points={dots(way.line, px)} />
      {off && way.blocked && <polyline className="plan-way-bad" points={dots(way.blocked, px)} />}
      {off && way.bump && (
        <g className="plan-bump">
          <Outline item={way.bump} px={px} />
        </g>
      )}
      {off && way.offer && <polyline className="plan-way-offer" points={dots(way.offer, px)} />}
    </g>
  )
}

/** Its points, which can be dragged while the path is edited. */
function RoutePoints({ px }: { px: ToPx }) {
  const way = useWay()
  const editing = useCell((s) => s.teachTab === 'mobile')
  const production = useCell((s) => s.teachOpen && s.teachTab === 'line')
  const picking = useCell((s) => s.picking === 'path')
  const point = useCell((s) => s.point)
  const off = usePlay((s) => s.mode === 'off')
  if (!way) return null
  const grab = editing && off
  const hold = (act: (e: PointerEvent) => void) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    act(e.nativeEvent)
  }
  return (
    <g className="plan-points" data-grab={grab} pointerEvents={grab ? 'auto' : 'none'}>
      {grab && !picking && middles(way.nodes).map((m) => (
        <g key={m.after} className="plan-middle" transform={`translate(${px(m.x, m.y).join()})`} onPointerDown={hold((e) => startMiddle(m.after, e))}>
          <circle className="plan-touch" r={16} />
          <circle r={5} />
        </g>
      ))}
      {way.nodes.map((n, i) => production && !off && n.stop ? null : (
        <g key={n.id} transform={`translate(${px(n.x, n.y).join()})`} data-selected={grab && n.id === point} onPointerDown={i > 0 ? hold((e) => startPoint(n.id, e)) : undefined}>
          {i > 0 && (
            <>
              <circle className="plan-touch" r={20} />
              <circle r={n.stop ? 11 : 8} />
              <text y={4.5} className="plan-point-name">{i}</text>
            </>
          )}
          {n.stop && (
            <text className="plan-stop" y={i > 0 ? 28 : -26}>
              {production ? 'Arm works here' : stopWords[n.stop.kind].label}
            </text>
          )}
        </g>
      ))}
    </g>
  )
}

function Outline({ item, px }: { item: Item; px: (x: number, y: number) => Px }) {
  const [w, d] = [item.size[0] / 2, item.size[1] / 2]
  const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => px(...toCell(item, x, y)).join())
  return <polygon points={corners.join(' ')} />
}

const topOf = (item: Item) => {
  const s = surfaces(item)[0]
  return s ? item.z + s.z : 0.75
}

const press = (e: ReactPointerEvent, id: string) => {
  if (e.button !== 0) return
  const { selected, set, picking, pick, say } = useCell.getState()
  if (isPlaying()) return say('The task is playing. Press Reset to change the cell.')
  if (picking) {
    e.preventDefault()
    const at = pointAt(e.clientX, e.clientY)
    if (at) pick(id, at)
    return
  }
  // A finger selects first and moves second, so the plan can be shifted anywhere.
  if (e.pointerType === 'touch' && selected !== id) return set({ selected: id })
  e.preventDefault()
  startDrag(id, e.nativeEvent)
}

function Grid({ size: [w, h], origin, scale }: { size: Px; origin: Px; scale: number }) {
  const lines = (step: number) => {
    const s = step * scale
    if (s < 9) return ''
    const d: string[] = []
    for (let x = ((origin[0] % s) + s) % s; x < w; x += s) d.push(`M${x.toFixed(1)} 0V${h}`)
    for (let y = ((origin[1] % s) + s) % s; y < h; y += s) d.push(`M0 ${y.toFixed(1)}H${w}`)
    return d.join('')
  }
  return (
    <g className="plan-grid">
      <path d={lines(0.1)} opacity={0.4} />
      <path d={lines(0.5)} />
      <path d={lines(1)} className="plan-metre" />
    </g>
  )
}

function ReachCircles({ at, scale, level }: { at: Px; scale: number; level: number }) {
  const { robotId, gripper, hand } = useStudio()
  const most = armModel(robotId, gripper, hand).reach.radius
  const [down, setDown] = useState<number | null>(null)
  // Finding the inner circle takes a moment, so the drawing does not wait for it.
  useEffect(() => {
    const later = setTimeout(() => setDown(downReach(robotId, gripper, level, hand)), 60)
    return () => clearTimeout(later)
  }, [robotId, gripper, level, hand])
  const label = (r: number, text: string) => (
    <text className="plan-reach-name" x={at[0]} y={at[1] - r * scale - 6}>
      {text}
    </text>
  )
  return (
    <g className="plan-reach" pointerEvents="none">
      <circle cx={at[0]} cy={at[1]} r={most * scale} />
      {label(most, `Farthest reach ${mm(most)}`)}
      {down !== null && (
        <>
          <circle className="plan-reach-down" cx={at[0]} cy={at[1]} r={down * scale} />
          {label(down, `Tool pointing down, ${mm(level)} high: ${mm(down)}`)}
        </>
      )}
    </g>
  )
}

/** One item, drawn around its centre with `k` pixels to the metre. */
function Symbol({ item, k }: { item: Item; k: number }) {
  const { kind } = item
  const [w, d] = [item.size[0] * k, item.size[1] * k]
  const body = (r = 1) => <rect className="plan-body" x={-w / 2} y={-d / 2} width={w} height={d} rx={r} />
  const lines = (d_: string) => <path className="plan-line" d={d_} />
  if (kind === 'table') {
    const l = TABLE.leg * k
    return (
      <>
        {body(2)}
        {[-1, 1].flatMap((sx) =>
          [-1, 1].map((sy) => (
            <rect key={`${sx}${sy}`} className="plan-hidden" x={sx * (w / 2 - l / 2) - l / 2} y={sy * (d / 2 - l / 2) - l / 2} width={l} height={l} />
          )),
        )}
      </>
    )
  }
  if (kind === 'conveyor') {
    const rail = 0.025 * k
    const n = Math.max(2, Math.round(item.size[0] / 0.4))
    const a = Math.min(d * 0.16, 9)
    const arrows = Array.from({ length: n }, (_, i) => -w / 2 + (w * (i + 0.5)) / n)
    return (
      <>
        {body()}
        {lines(`M${-w / 2} ${-d / 2 + rail}H${w / 2}M${-w / 2} ${d / 2 - rail}H${w / 2}`)}
        <path className="plan-arrow" d={arrows.map((x) => `M${x - a / 2} ${-a}L${x + a / 2} 0L${x - a / 2} ${a}`).join('')} />
        {item.hood && <rect className="plan-hood" x={item.hood.end === 'in' ? -w / 2 : w / 2 - HOOD.length * k} y={-d / 2} width={HOOD.length * k} height={d} />}
      </>
    )
  }
  if (kind === 'pallet') {
    const boards = [0.145, 0.1, 0.145, 0.1, 0.145]
    const gap = (item.size[1] - boards.reduce((a, b) => a + b)) / 4
    let y = -item.size[1] / 2
    const d_ = boards.map((b, i) => {
      const [y0, y1] = [y, y + b]
      y += b + gap
      return `${i ? `M${-w / 2} ${y0 * k}H${w / 2}` : ''}${i < 4 ? `M${-w / 2} ${y1 * k}H${w / 2}` : ''}`
    })
    return (
      <>
        {body()}
        {lines(d_.join(''))}
      </>
    )
  }
  if (kind === 'box' && item.stage === 'raw') return <rect className="plan-raw" x={-w / 2} y={-d / 2} width={w} height={d} />
  if (kind === 'box' && (item.make === 'metal' || item.stage)) {
    const r = Math.min(w * 0.13, d * 0.24)
    return (
      <>
        {body(1)}
        {[-1, 1].map((s) => (
          <circle key={s} className="plan-line" cx={s * w * 0.27} r={r} />
        ))}
      </>
    )
  }
  if (kind === 'box' && item.make === 'crate') {
    const t = Math.min(0.02 * k, d * 0.12)
    return (
      <>
        {body(2)}
        <rect className="plan-line" x={-w / 2 + t} y={-d / 2 + t} width={w - 2 * t} height={d - 2 * t} />
      </>
    )
  }
  if (kind === 'box') {
    const t = Math.min(0.05 * k, d * 0.3) / 2
    return (
      <>
        {body()}
        {lines(`M${-w / 2} ${-t}H${w / 2}M${-w / 2} ${t}H${w / 2}`)}
      </>
    )
  }
  if (kind === 'fence') {
    const p = Math.max(d, 5)
    return (
      <>
        <rect className="plan-touch" x={-w / 2} y={-12} width={w} height={24} />
        <line className="plan-fence" x1={-w / 2} x2={w / 2} y1={0} y2={0} />
        {[-1, 1].map((s) => (
          <rect key={s} className="plan-post" x={s * (w / 2 - p / 2) - p / 2} y={-p / 2} width={p} height={p} />
        ))}
      </>
    )
  }
  if (kind === 'cnc') {
    const [s] = surfaces(item)
    const x0 = -w / 2 + CNC.wall * k
    const x1 = w / 2 - CNC.column * k
    return (
      <>
        {body(3)}
        <rect className="plan-hollow" x={x0} y={-d / 2 + CNC.back * k} width={2 * s.half[0] * k} height={2 * s.half[1] * k} />
        <path className="plan-door" d={`M${x0 + (item.door ?? 0) * (x1 - x0)} ${d / 2}H${x1 + (item.door ?? 0) * 0.9 * CNC.column * k}`} />
      </>
    )
  }
  if (kind === 'battery') {
    // The bolt stands at the back, and the bar at the front, where the humanoid stands.
    const s = Math.min(w, d) * 0.3
    return (
      <>
        {body(3)}
        <path className="plan-door" d={`M${-w * 0.3} ${d / 2}H${w * 0.3}`} />
        <path className="plan-line" d={`M${s * 0.25} ${-s}L${-s * 0.45} ${s * 0.15}H${s * 0.4}L${-s * 0.25} ${s}`} />
      </>
    )
  }
  if (isHumanoid(kind)) {
    // Its footprint, the shoulders and the head. The arrow says which way it looks.
    const [head, tip] = [Math.min(w, d) * 0.27, w / 2]
    return (
      <>
        <rect className="plan-foot" x={-w / 2} y={-d / 2} width={w} height={d} rx={4} />
        <rect className="plan-body plan-torso" x={-w * 0.27} y={-d * 0.47} width={w * 0.54} height={d * 0.94} rx={w * 0.26} />
        <circle className="plan-body plan-torso" r={head} />
        <path className="plan-arrow" d={`M${tip + 2} ${-head * 0.7}L${tip + 2 + head * 0.7} 0L${tip + 2} ${head * 0.7}`} />
      </>
    )
  }
  const a = d * 0.13
  return (
    <>
      {body(d * 0.09)}
      <path className="plan-arrow" d={`M${w * 0.36 - a} ${-a}L${w * 0.36} 0L${w * 0.36 - a} ${a}`} />
    </>
  )
}

/** The robot from above: its stand, and the outline of every link in its present pose. */
function Arm({ at, scale, standBad, links }: { at: Px; scale: number; standBad: boolean; links: Set<number> }) {
  const { robotId, gripper, hand, closed, goal: still } = useStudio()
  const frame = useFrameNow()
  const goal = frame?.joints ?? still
  const grip = frame?.grip ?? (closed ? GRIPPER_CLOSED : 0)
  const place = useCell((s) => s.place)
  const chosen = useCell((s) => s.selected === ROBOT)
  const pieces = useMemo(() => {
    const model = models[robotId]
    const arm = armSolids(model, goal, gripper ? grip : null, hand)
    const all = [
      ...arm.links.flatMap((ps, link) => ps.map((p) => ({ p, link }))),
      ...arm.gripper.map((p) => ({ p, link: model.links.length })),
    ]
    return all
      .sort((a, b) => a.p.center[2] - b.p.center[2])
      .map(({ p, link }) => ({ link, shape: outline(p.points.map((q) => [q[0], q[1]] as const)) }))
  }, [robotId, goal, gripper, grip, hand])
  const turned = { x: 0, y: 0, turn: place.turn }
  return (
    <g transform={`translate(${at.join()})`} onPointerDown={(e) => press(e, ROBOT)} className="plan-robot" data-selected={chosen}>
      <circle className="plan-stand" data-bad={standBad} r={STAND_RADIUS * scale} />
      {pieces.map(({ link, shape }, i) => (
        <polygon
          key={i}
          className="plan-link"
          data-bad={links.has(link)}
          points={shape
            .map(([x, y]) => {
              const [u, v] = toCell(turned, x, y)
              return `${(u * scale).toFixed(1)},${(-v * scale).toFixed(1)}`
            })
            .join(' ')}
        />
      ))}
      <path className="plan-centre" d="M-7 0H7M0 -7V7" />
    </g>
  )
}

/** A dimension line beside the line from a to b, on its right-hand side. */
function Dim({ a, b, side, text }: { a: Px; b: Px; side: number; text: string }): ReactNode {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (length < 4) return null
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const [nx, ny] = [-uy, ux]
  const [p, q] = [a, b].map(([x, y]): Px => [x + nx * side, y + ny * side])
  const mark = ([x, y]: Px) => `M${x - (ux + nx) * 4} ${y - (uy + ny) * 4}L${x + (ux + nx) * 4} ${y + (uy + ny) * 4}`
  let angle = (Math.atan2(uy, ux) * 180) / Math.PI
  if (angle > 89.9) angle -= 180
  if (angle <= -90.1) angle += 180
  return (
    <g className="plan-dim">
      <path
        d={
          [a, b].map(([x, y]) => `M${x + nx * 6} ${y + ny * 6}L${x + nx * (side + 5)} ${y + ny * (side + 5)}`).join('') +
          `M${p.join(' ')}L${q.join(' ')}`
        }
      />
      <path className="plan-tick" d={mark(p) + mark(q)} />
      <text transform={`translate(${(p[0] + q[0]) / 2},${(p[1] + q[1]) / 2}) rotate(${angle})`} y={4}>
        {text}
      </text>
    </g>
  )
}

function Selected({ item, px, scale, busy }: { item: Item; px: (x: number, y: number) => Px; scale: number; busy: boolean }) {
  const place = useCell((s) => s.place)
  const [w, d] = [item.size[0] / 2, item.size[1] / 2]
  const corner = (x: number, y: number) => px(...toCell(item, x, y))
  const base = px(place.x, place.y)
  const at = px(item.x, item.y)
  const away = Math.hypot(item.x - place.x, item.y - place.y)
  const half: Px = [(at[0] + base[0]) / 2, (at[1] + base[1]) / 2]
  return (
    <g className="plan-selection" pointerEvents="none">
      {away * scale > 90 && (
        <>
          <line className="plan-away" x1={base[0]} y1={base[1]} x2={at[0]} y2={at[1]} />
          <text x={half[0]} y={half[1] + 4}>
            {mm(away)}
          </text>
        </>
      )}
      <polygon points={[corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)].map((p) => p.join()).join(' ')} />
      {/* On the side away from the robot, where there is more room. */}
      {toItem(item, place.x, place.y)[1] < 0 ? (
        <Dim a={corner(w, d)} b={corner(-w, d)} side={24} text={mm(item.size[0])} />
      ) : (
        <Dim a={corner(-w, -d)} b={corner(w, -d)} side={24} text={mm(item.size[0])} />
      )}
      <Dim a={corner(-w, d)} b={corner(-w, -d)} side={24} text={mm(item.size[1])} />
      {!busy && <TurnKnob id={item.id} at={at} turn={item.turn} radius={w * scale + 30} />}
    </g>
  )
}

function TurnKnob({ id, at, turn, radius }: { id: string; at: Px; turn: number; radius: number }) {
  return (
    <g
      transform={`translate(${at.join()}) rotate(${-turn})`}
      className="plan-knob"
      pointerEvents="auto"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        startTurn(id, e.nativeEvent)
      }}
    >
      <line x1={radius - 24} x2={radius - 8} />
      <circle cx={radius} r={20} className="plan-touch" />
      <circle cx={radius} r={8} />
    </g>
  )
}
