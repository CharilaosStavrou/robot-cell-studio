/** What the comparison of two production lines shows below the pictures: the verdict, the time for one box, and the shift. */
import { useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { isWalker } from '../cell/compare.ts'
import type { Doer, Side } from '../cell/compare.ts'
import { secs } from '../cell/secs.ts'
import { STARVED, enoughFor, waitsForBoxes } from '../cell/enough.ts'
import { perBox, useWords, uses } from '../cell/split.ts'
import type { Use } from '../cell/split.ts'
import { the as named, naming, verdict } from '../cell/verdict.ts'
import type { Told } from '../cell/verdict.ts'
import { catalog } from '../robots/catalog.ts'
import { TURN_SPEED, WALK_SPEED, humanoidCatalog } from '../robots/humanoidCatalog.ts'
import { humanoidOf } from '../cell/items.ts'
import { mixedOf, useCompare, worked } from '../state/compare.ts'
import type { Worked } from '../state/compare.ts'
import { span } from './WalkerLine.tsx'

export const nameOf = (who: Doer) => (isWalker(who) ? humanoidCatalog[who].short : (catalog[who].short ?? catalog[who].name))
/** With its article, inside a sentence. */
const the = (who: Doer) => named({ who, name: nameOf(who) })
type Pair<T> = readonly [T, T]
/** What the line moves, in words: boxes, or parts when they are of metal. */
const useSay = () => naming(useCompare((s) => s.cell?.line?.part.make !== 'metal'))

const noTime = Object.fromEntries(uses.map((u) => [u, 0])) as Record<Use, number>
function told(side: Side, w: Worked | null): Told {
  const box = w && perBox(w.split)
  return { who: side.robot, name: nameOf(side.robot), why: side.why, boxes: w?.split.boxes ?? 0, seconds: box?.seconds ?? 0, of: box?.of ?? noTime, starved: w !== null && waitsForBoxes(w.run) > STARVED }
}
export const workedOf = (side: Side | null, every: number | null) => (side?.kit ? worked(side.kit, every) : null)

/** At the top: who puts down more and why, and that only one robot stands in each cell. */
export function VerdictText({ sides, pair }: { sides: Pair<Side | null>; pair: Pair<Doer> }) {
  const [every, cell] = [useCompare((s) => s.every), useCompare((s) => s.cell)]
  const say = useSay()
  const [a, b] = sides
  const hours = cell!.line!.hours
  if (!a || !b) return <section className="verdict" aria-live="polite" />
  const { head, more } = verdict([told(a, workedOf(a, every)), told(b, workedOf(b, every))], hours, cell!.line!.part.make !== 'metal')
  const walker = pair.find(isWalker)
  const arm = pair.find((p) => !isWalker(p))
  const added = sides.find((s) => s?.added)?.added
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
export function Splits({ sides }: { sides: Pair<Side | null> }) {
  const [every, cell] = [useCompare((s) => s.every), useCompare((s) => s.cell)]
  const say = useSay()
  const all = sides.map((s) => workedOf(s, every))
  const boxes = all.map((w) => w && perBox(w.split))
  const longest = Math.max(...boxes.map((b) => b?.seconds ?? 0))
  const interval = every ?? cell!.line!.belt.interval
  const enough = useMemo(() => {
    const kits = all.flatMap((w) => (w ? [w.kit] : []))
    return kits.length ? enoughFor(kits, interval) : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all[0], all[1], interval])
  if (!longest) return null
  return (
    <section className="split">
      <h3>{say('The time for one box')}</h3>
      <p className="note-small">{say('The whole shift, divided by the boxes that were put down. Both bars have the same scale.')}</p>
      {sides.map((side, i) => {
        const [w, box] = [all[i], boxes[i]]
        if (!side || !w || !box) return <div key={i} className="split-side" />
        // Less than that would read as 0.0 s.
        const shown = uses.filter((u) => box.of[u] >= 0.05)
        const starved = waitsForBoxes(w.run) > STARVED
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

const [H, LEFT, RIGHT, TOP, FLOOR] = [210, 44, 92, 12, 182]
/** Narrower on a phone, so that the letters stay as large as on a desktop. */
const wide = () => (window.innerWidth > 860 ? 560 : Math.max(330, window.innerWidth - 24))
/** Boxes put down so far, hour by hour, with the stops for the battery. A press shows that moment in both cells. */
export function Rise({ sides }: { sides: Pair<Side | null> }) {
  const [every, cell] = [useCompare((s) => s.every), useCompare((s) => s.cell)]
  const say = useSay()
  const W = wide()
  const time = useCompare((s) => Math.round(s.time / 20) * 20)
  const box = useRef<SVGSVGElement>(null)
  const [over, setOver] = useState<number | null>(null)
  const runs = sides.map((s) => workedOf(s, every)?.run ?? null)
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
  const there = runs.flatMap((r, i) => (r ? [{ i, who: sides[i]!.robot, n: count(i, seconds) }] : []))
  if (!there.length) return null
  // Names at the ends of the lines, never on top of each other.
  const names = [...there].sort((a, b) => b.n - a.n).map((l, k, list) => ({ ...l, at: k && y(l.n) - y(list[0].n) < 30 ? y(list[0].n) + 30 : y(l.n) }))
  const shown = over ?? (time > 0 ? time : null)
  return (
    <section className="rise">
      <h3>{say('Boxes put down over the shift')}</h3>
      <p className="note-small" style={{ margin: 0 }}>
        {shown === null ? (runs.some((r) => r?.stops.length) ? 'Circles: it goes to change or charge its battery.' : 'Press on a moment to see it in both cells.') : `After ${span(shown)}: ${there.map((l) => `${nameOf(l.who)} ${count(l.i, shown).toLocaleString('en-US')}`).join(', ')}.`}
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
export function NotIn({ pair }: { pair: Pair<Doer> }) {
  const cell = useCompare((s) => s.cell)
  const walks = mixedOf(pair)
  const line = cell!.line!
  const pace = humanoidOf(cell!.items)?.pace ?? WALK_SPEED.usual
  return (
    <section className="not-in">
      <h3>Not in this result</h3>
      <ul>
        <li><strong>Cost.</strong> Neither the price nor the running cost.</li>
        <li><strong>Safety.</strong> No fence, scanner or risk assessment is compared. This is not a safety assessment.</li>
        <li><strong>Grip.</strong> Whether {walks ? 'suction or two palms hold' : 'the gripper holds'} the real carton is not calculated.</li>
        {walks && <li><strong>Balance while walking.</strong> It is not simulated, and neither are motors and control.</li>}
      </ul>
      <p className="note-small">
        All times are estimates{walks ? ' on both sides' : ''}. {pair.some((p) => !isWalker(p)) && `An arm moves at ${Math.round(line.pace * 100)}% of the joint speeds in its data sheet.`}{' '}
        {walks && `A humanoid walks at ${pace} m/s and turns on the spot at ${TURN_SPEED} degrees per second. Both are our assumptions, the same for Apollo and the G1, because no maker gives these values. So a difference between Apollo and the G1 comes from our assumptions and from their size, not from measured speeds.`}
      </p>
    </section>
  )
}
