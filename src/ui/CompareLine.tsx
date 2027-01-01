/** What the comparison of two production lines shows below the pictures: the verdict, the time for one box, and the shift. */
import './oee.css'
import { useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { isWalker } from '../cell/sides.ts'
import type { Side } from '../cell/compare.ts'
import type { Doer } from '../cell/sides.ts'
import { secs } from '../cell/secs.ts'
import { STARVED, enoughFor, waitsForBoxes } from '../cell/enough.ts'
import { SHIFTS, breaks } from '../cell/faults.ts'
import type { Faults } from '../cell/faults.ts'
import { oeeOf } from '../cell/oee.ts'
import type { Times } from '../cell/losses.ts'
import { perBox, useWords, uses } from '../cell/split.ts'
import type { Split, Use } from '../cell/split.ts'
import { the as named, naming, oeeText, verdict } from '../cell/verdict.ts'
import type { Told } from '../cell/verdict.ts'
import { TURN_SPEED, WALK_SPEED } from '../robots/humanoidCatalog.ts'
import { humanoidOf } from '../cell/items.ts'
import { mixedOf, useCompare } from '../state/compare.ts'
import { worked } from '../state/worked.ts'
import type { Worked } from '../state/worked.ts'
import type { Many } from '../cell/many.ts'
import { useMany } from '../state/shifts.ts'
import { FaultFields, repairsOf, withFault } from './Breakdowns.tsx'
import { LossBar, OWN_BEST, lossText, pct1 } from './Oee.tsx'
import { nameOf } from '../cell/names.ts'
import { span } from './WalkerLine.tsx'

/** With its article, inside a sentence. */
const the = (who: Doer) => named({ who, name: nameOf(who) })
type Pair<T> = readonly [T, T]
/** What the line moves, in words: boxes, or parts when they are of metal. */
const useSay = () => naming(useCompare((s) => s.cell?.line?.part.make !== 'metal'))

/** What is known about one side: the shift that plays, and the average of many when something can break down. */
export interface View {
  side: Side
  w: Worked | null
  /** All the shifts, when something can break down. */
  many: Many | null
  /** Something can break down, so the numbers are averages. They come a moment later. */
  broken: boolean
  split: Split | null
  times: Times | null
  /** Stops for the battery. */
  stops: number | null
}
export function useView(side: Side | null): View | null {
  const [every, faults] = [useCompare((s) => s.every), useCompare((s) => s.faults)]
  const w = side?.kit ? worked(side.kit, every, faults) : null
  const many = useMany(w?.kit ?? null)
  const broken = breaks(faults)
  return useMemo(
    () => side && { side, w, many, broken, split: broken ? (many?.split ?? null) : (w?.split ?? null), times: broken ? (many?.times ?? null) : (w?.result.times ?? null), stops: broken ? (many?.stops ?? null) : (w?.result.duty?.stops ?? null) },
    [side, w, many, broken],
  )
}
/** It can do the job, but the average of its shifts is not there yet. */
const pending = (v: View) => v.w !== null && v.split === null

const noTime = Object.fromEntries(uses.map((u) => [u, 0])) as Record<Use, number>
/** Waiting for boxes is looked at without breakdowns: a conveyor that is being repaired is no reason to ask for more boxes. */
const starves = (v: View, every: number | null) => v.side.kit !== null && waitsForBoxes(worked(v.side.kit, every).run) > STARVED
function told(v: View, every: number | null): Told {
  const box = v.split && perBox(v.split)
  return { who: v.side.robot, name: nameOf(v.side.robot), why: v.side.why, boxes: v.split?.boxes ?? 0, seconds: box?.seconds ?? 0, of: box?.of ?? noTime, starved: starves(v, every) }
}

/** At the top: who puts down more and why, and that only one robot stands in each cell. */
export function VerdictText({ views, pair }: { views: Pair<View | null>; pair: Pair<Doer> }) {
  const [every, cell] = [useCompare((s) => s.every), useCompare((s) => s.cell)]
  const say = useSay()
  const [a, b] = views
  const hours = cell!.line!.hours
  if (!a || !b) return <section className="verdict" aria-live="polite" />
  if (pending(a) || pending(b)) return <section className="verdict" aria-live="polite"><p>Running {SHIFTS} shifts with breakdowns for both…</p></section>
  const { head, more } = verdict([told(a, every), told(b, every)], hours, cell!.line!.part.make !== 'metal', a.broken ? SHIFTS : null)
  const walker = pair.find(isWalker)
  const arm = pair.find((p) => !isWalker(p))
  const added = views.find((v) => v?.side.added)?.side.added
  return (
    <section className="verdict" aria-live="polite">
      <h3>{head}</h3>
      {more && <p>{more}</p>}
      {walker && (
        <p className="note-small">
          Only the robot that does the job stands in its cell{arm && `: ${the(arm)} without ${the(walker)} and the battery station, ${the(walker)} without the stand of ${the(arm)}`}. Everything else is the same, also the places of the {say('boxes')}.
          {added && ` ${added.map((x) => (x === 'battery' ? 'a battery station' : the(walker))).join(' and ').replace(/^./, (c) => c.toUpperCase())} ${added.length > 1 ? 'are' : 'is'} not in your cell, so the app put ${added.length > 1 ? 'them' : 'it'} there for this comparison.`}
        </p>
      )}
      {!arm && (
        <p className="note-small">
          <strong>A difference between Apollo and the G1 comes from our assumptions and from their size, not from measured speeds.</strong> No maker gives a walking or a turning speed.
        </p>
      )}
      {every !== null && (
        <p className="note-small">
          Compared with a new {say('box')} every {secs(every)}, and not every {secs(cell!.line!.belt.interval)} as in your cell.{' '}
          <button className="link" onClick={() => useCompare.setState({ every: null })}>
            Back to every {secs(cell!.line!.belt.interval)}
          </button>
        </p>
      )}
    </section>
  )
}

/** One bar for each side. Both have the same scale, so the longer one takes longer for a box. */
export function Splits({ views }: { views: Pair<View | null> }) {
  const [every, cell] = [useCompare((s) => s.every), useCompare((s) => s.cell)]
  const say = useSay()
  const boxes = views.map((v) => v?.split && perBox(v.split))
  const longest = Math.max(...boxes.map((b) => b?.seconds ?? 0))
  const interval = every ?? cell!.line!.belt.interval
  const [x, y] = views.map((v) => v?.side.kit ?? null)
  const enough = useMemo(() => {
    const kits = [x, y].flatMap((k) => (k ? [worked(k, every).kit] : []))
    return kits.length ? enoughFor(kits, interval) : null
  }, [x, y, every, interval])
  if (!longest) return null
  return (
    <section className="split">
      <h3>{say('The time for one box')}</h3>
      <p className="note-small">{say(`The whole shift, divided by the boxes that were put down${views.some((v) => v?.broken) ? `, on average over ${SHIFTS} shifts` : ''}. Both bars have the same scale.`)}</p>
      {views.map((v, i) => {
        const box = boxes[i]
        if (!v || !box) return <div key={i} className="split-side" />
        const { side } = v
        // Less than that would read as 0.0 s.
        const shown = uses.filter((u) => box.of[u] >= 0.05)
        const starved = starves(v, every)
        return (
          <div key={i} className="split-side">
            <header>
              <strong>{nameOf(side.robot)}</strong>
              <span>{box.seconds.toFixed(1)} s</span>
            </header>
            <div className="split-bar" role="img" aria-label={`${nameOf(side.robot)}, ${box.seconds.toFixed(1)} seconds for one ${say('box')}: ${shown.map((u) => `${useWords[u].toLowerCase()} ${box.of[u].toFixed(1)}`).join(', ')}`}>
              {shown.map((u) => (
                <i key={u} data-use={u} style={{ width: `${(box.of[u] / longest) * 100}%` }} title={`${useWords[u]}: ${box.of[u].toFixed(1)} s`} />
              ))}
            </div>
            <ul className="split-key">
              {shown.map((u) => (
                <li key={u}>
                  <i data-use={u} />
                  {useWords[u]}
                  <b>{box.of[u].toFixed(1)} s</b>
                </li>
              ))}
            </ul>
            {starved && (
              <div className="starved" role="status">
                <strong>The {cell!.items.find((x) => x.id === cell!.line!.from)?.kind === 'table' ? say('supply of boxes') : 'conveyor'} limits this side.</strong> A new {say('box')} comes every {secs(interval)}, so {the(side.robot)} waits {box.of.wait.toFixed(1)} s for each one. It could do more.
                {enough !== null ? (
                  <div>
                    <button className="button" onClick={() => useCompare.setState({ every: enough })}>
                      {say('Compare with enough boxes for both')}
                    </button>
                  </div>
                ) : (
                  ' Even with a full conveyor it would wait, because the belt is too slow.'
                )}
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

/** The OEE of both, each against its own best, and how often they break down. */
export function OeeSides({ views }: { views: Pair<View | null> }) {
  const [every, cell, faults] = [useCompare((s) => s.every), useCompare((s) => s.cell), useCompare((s) => s.faults)]
  const say = useSay()
  const [a, b] = views
  if (!views.some((v) => v?.w)) return null
  const both = a?.times && b?.times ? oeeText([told(a, every), told(b, every)], [oeeOf(a.times).oee, oeeOf(b.times).oee], cell!.line!.part.make !== 'metal') : null
  const put = (next: Faults | undefined) => useCompare.setState({ faults: next })
  // The next one in which something happens on either side.
  const next = faults && Array.from({ length: SHIFTS - 1 }, (_, i) => ((faults.shift + i) % SHIFTS) + 1)
  const runs = views.flatMap((v) => (v?.w ? [v.w] : []))
  const find = () => next?.find((shift) => runs.some((w) => repairsOf(worked(w.kit, null, { ...faults!, shift }).run).length > 0))
  return (
    <section className="split oee-sides">
      <h3>OEE</h3>
      <p>{both} {OWN_BEST}</p>
      <div className="oee-set">
        <FaultFields name="Breakdowns of the robot, the same on both sides" fault={faults?.robot} onChange={(f) => put(withFault(faults, 'robot', f))} />
        {faults && (
          <div className="shift-pick" role="group" aria-label="The shift in the pictures">
            <button className="button" aria-label="The shift before" disabled={faults.shift <= 1} onClick={() => put({ ...faults, shift: faults.shift - 1 })}>
              ‹
            </button>
            <strong>
              Shift {faults.shift} of {SHIFTS}
            </strong>
            <button className="button" aria-label="The next shift" disabled={faults.shift >= SHIFTS} onClick={() => put({ ...faults, shift: faults.shift + 1 })}>
              ›
            </button>
            <button className="button" onClick={() => { const shift = find(); if (shift) put({ ...faults, shift }) }}>
              Next one with a breakdown
            </button>
            <p>This one plays in the pictures. All other numbers are averages of {SHIFTS} shifts.</p>
          </div>
        )}
      </div>
      {views.map((v, i) => (
        <div key={i} className="split-side">
          {v?.w && (
            <>
              <header>
                <strong>{nameOf(v.side.robot)}</strong>
                <span>{v.times ? pct1(oeeOf(v.times).oee) : '…'}</span>
              </header>
              {v.times && (
                <>
                  <p className="factors"><span>= availability {pct1(oeeOf(v.times).availability)} × performance {pct1(oeeOf(v.times).performance)} × quality {pct1(oeeOf(v.times).quality)}</span></p>
                  <LossBar times={v.times} name={nameOf(v.side.robot)} what={say('boxes')} />
                  <p>{lossText(v.times, say('boxes'))} Its own best is {v.times.ideal.toFixed(1)} s for one {say('box')}.</p>
                </>
              )}
            </>
          )}
        </div>
      ))}
    </section>
  )
}

const [H, LEFT, RIGHT, TOP, FLOOR] = [210, 44, 92, 12, 182]
/** Narrower on a phone, so that the letters stay as large as on a desktop. */
const wide = () => (window.innerWidth > 860 ? 560 : Math.max(330, window.innerWidth - 24))
/** Boxes put down so far, hour by hour, with the stops for the battery. A press shows that moment in both cells. */
export function Rise({ views }: { views: Pair<View | null> }) {
  const cell = useCompare((s) => s.cell)
  const say = useSay()
  const W = wide()
  const time = useCompare((s) => Math.round(s.time / 20) * 20)
  const box = useRef<SVGSVGElement>(null)
  const [over, setOver] = useState<number | null>(null)
  const runs = views.map((v) => v?.w?.run ?? null)
  const faults = useCompare((s) => s.faults)
  const seconds = cell!.line!.hours * 3600
  const count = (i: number, t: number) => {
    const done = runs[i]!.done
    let [low, high] = [0, done.length]
    while (low < high) {
      const mid = (low + high) >> 1
      if (done[mid] <= t) low = mid + 1
      else high = mid
    }
    return low
  }
  const most = Math.max(1, ...runs.map((r, i) => (r ? count(i, seconds) : 0)))
  const step = [5, 10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((n) => most / n <= 4.5) ?? 10000
  const top = Math.ceil(most / step) * step
  const x = (t: number) => LEFT + (t / seconds) * (W - LEFT - RIGHT)
  const y = (n: number) => TOP + (1 - n / top) * (FLOOR - TOP)
  const hours = seconds / 3600
  const gap = [0.25, 0.5, 1, 2, 4, 6].find((n) => hours / n <= W / 70) ?? 6
  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return Math.min(seconds, Math.max(0, ((((e.clientX - r.left) / r.width) * W - LEFT) / (W - LEFT - RIGHT)) * seconds))
  }
  const there = runs.flatMap((r, i) => (r ? [{ i, who: views[i]!.side.robot, n: count(i, seconds) }] : []))
  if (!there.length) return null
  // Names at the ends of the lines, never on top of each other.
  const names = [...there].sort((a, b) => b.n - a.n).map((l, k, list) => ({ ...l, at: k && y(l.n) - y(list[0].n) < 30 ? y(list[0].n) + 30 : y(l.n) }))
  const shown = over ?? (time > 0 ? time : null)
  return (
    <section className="rise">
      <h3>{say('Boxes put down over the shift')}</h3>
      <p className="note-small" style={{ margin: 0 }}>
        {faults && `Shift ${faults.shift} of ${SHIFTS}, as in the pictures. `}
        {shown === null ? `${runs.some((r) => r?.stops.length) ? 'Circles: it goes to change or charge its battery. ' : ''}${runs.some((r) => r && Object.values(r.downs).some((d) => d.length)) ? 'Red: something is being repaired.' : ''}` || 'Press on a moment to see it in both cells.' : `After ${span(shown)}: ${there.map((l) => `${nameOf(l.who)} ${count(l.i, shown).toLocaleString('en-US')}`).join(', ')}.`}
      </p>
      <svg
        ref={box}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${say('Boxes put down over')} ${hours} h. ${there.map((l) => `${nameOf(l.who)} ${l.n}${runs[l.i]!.stops.length ? `, with ${runs[l.i]!.stops.length} battery stops` : ''}`).join('. ')}.`}
        onPointerMove={(e) => setOver(at(e))}
        onPointerLeave={() => setOver(null)}
        onPointerDown={(e) => useCompare.setState({ time: at(e), playing: false })}
      >
        {Array.from({ length: Math.round(top / step) + 1 }, (_, k) => k * step).map((n) => (
          <g key={n}>
            <line className="rise-grid" x1={LEFT} x2={W - RIGHT} y1={y(n)} y2={y(n)} />
            <text x={LEFT - 7} y={y(n) + 4} textAnchor="end">
              {n.toLocaleString('en-US')}
            </text>
          </g>
        ))}
        {Array.from({ length: Math.floor(hours / gap + 1e-9) + 1 }, (_, k) => k * gap).map((h) => (
          <text key={h} x={x(h * 3600)} y={H - 8} textAnchor="middle">
            {h} h
          </text>
        ))}
        {there.map((l) => (
          <path key={l.i} data-side={l.i} d={`M${Array.from({ length: 241 }, (_, k) => (seconds * k) / 240).map((t) => `${x(t).toFixed(1)} ${y(count(l.i, t)).toFixed(1)}`).join('L')}`} />
        ))}
        {there.flatMap((l) =>
          repairsOf(runs[l.i]!).map((r) => {
            const end = Math.min(seconds, r.start + r.seconds)
            return <path key={`${l.i} ${r.who} ${r.start}`} className="rise-down" d={`M${x(r.start).toFixed(1)} ${y(count(l.i, r.start)).toFixed(1)}L${x(end).toFixed(1)} ${y(count(l.i, end)).toFixed(1)}`} />
          }),
        )}
        {there.flatMap((l) =>
          runs[l.i]!.stops.map((s) => (
            <circle key={`${l.i} ${s.go}`} data-side={l.i} cx={x(s.go)} cy={y(count(l.i, s.go))} r={4}>
              <title>{`${nameOf(l.who)} goes to its battery station after ${span(s.go)}, for ${span(s.back - s.go)}`}</title>
            </circle>
          )),
        )}
        {names.map((l) => (
          <text key={l.i} x={W - RIGHT + 9} y={l.at - 2}>
            <tspan className="rise-name">{nameOf(l.who)}</tspan>
            <tspan x={W - RIGHT + 9} dy="14">
              {l.n.toLocaleString('en-US')}
            </tspan>
          </text>
        ))}
        {shown !== null && <line className="rise-now" x1={x(shown)} x2={x(shown)} y1={TOP} y2={FLOOR} />}
      </svg>
    </section>
  )
}

/** What nobody should read into the numbers. */
export function NotIn({ pair, cost }: { pair: Pair<Doer>; /** The cost is filled in, so it is in the result. */ cost: boolean }) {
  const cell = useCompare((s) => s.cell)
  const walks = mixedOf(pair)
  const line = cell!.line!
  const faults = useCompare((s) => s.faults)
  const pace = humanoidOf(cell!.items)?.pace ?? WALK_SPEED.usual
  return (
    <section className="not-in">
      <h3>Not in this result</h3>
      <ul>
        {!cost && <li><strong>Cost.</strong> Neither the price nor the running cost.</li>}
        <li><strong>Safety.</strong> No fence, scanner or risk assessment is compared. This is not a safety assessment.</li>
        <li><strong>Grip.</strong> Whether {walks ? 'suction or two palms hold' : 'the gripper holds'} the real carton is not calculated.</li>
        {!breaks(faults) && <li><strong>Breakdowns.</strong> None are set. You can set them above.</li>}
        {walks && <li><strong>Balance while walking.</strong> It is not simulated, and neither are motors and control.</li>}
      </ul>
      <p className="note-small">
        All times are estimates{walks ? ' on both sides' : ''}. {pair.some((p) => !isWalker(p)) && `An arm moves at ${Math.round(line.pace * 100)}% of the joint speeds in its data sheet.`}{' '}
        {walks && `A humanoid walks at ${pace} m/s and turns on the spot at ${TURN_SPEED} degrees per second. Both are our assumptions, the same for Apollo and the G1, because no maker gives these values. So a difference between Apollo and the G1 comes from our assumptions and from their size, not from measured speeds.`}
        {breaks(faults) && ' How often something breaks down and how long a repair takes are your assumptions. They are the same for both sides, because no maker gives them.'}
      </p>
    </section>
  )
}
