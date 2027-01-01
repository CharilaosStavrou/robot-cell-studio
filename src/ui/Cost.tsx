/** Cost and payback in the comparison with a humanoid: the numbers to fill in, what they come to, and a chart. */
import { useEffect, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { byHand, missingFor, problemOf, sideCost } from '../cell/cost.ts'
import type { Plant } from '../cell/cost.ts'
import { cheaperTexts, lineOf, scaleOf, stepsOf, waysOf } from '../cell/costChart.ts'
import type { Way } from '../cell/costChart.ts'
import { COMMON, OWN, currencies, noCost, ownOf, parseNumber, usesExample, withExamples, withField } from '../cell/costFields.ts'
import type { Common, Own } from '../cell/costFields.ts'
import { EXAMPLE, costMethod, costRows, costSentence, evenTexts, missingText, perBoxMoney, robotsText, signed } from '../cell/costWords.ts'
import { breaks } from '../cell/faults.ts'
import { isWalker } from '../cell/sides.ts'
import type { Doer } from '../cell/sides.ts'
import { the as named, naming } from '../cell/verdict.ts'
import { useCell } from '../state/cell.ts'
import { useCompare } from '../state/compare.ts'
import type { View } from './CompareLine.tsx'
import { nameOf } from './names.ts'
import './cost.css'

type Pair<T> = readonly [T, T]
const the = (who: Doer) => named({ who, name: nameOf(who) })
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

/** Good boxes of a robot in a shift, as the cost needs them. Null until the average is there, or when it cannot do the job. */
export function plantOf(v: View | null, scrap = 0): Plant | null {
  if (!v?.split) return null
  return { who: v.side.robot, boxes: v.split.boxes * (1 - scrap), each: v.broken && v.many ? v.many.shifts.map((s) => s.boxes * (1 - scrap)) : null }
}
/** Everything that can be worked out now. */
export function useCost(views: Pair<View | null>) {
  const cost = useCell((s) => s.cost) ?? noCost
  const line = useCompare((s) => s.cell?.line)
  const [hours, scrap] = [line?.hours ?? 8, line?.scrap ?? 0]
  const [a, b] = views
  return useMemo(() => {
    const plants = [plantOf(a, scrap), plantOf(b, scrap)] as const
    const sides = plants.map((p) => p && sideCost(cost, p, hours))
    const hand = byHand(cost)
    /** Filled in for everyone who can do the job. */
    const full = hand !== null && sides.some(Boolean) && sides.every((s, i) => (s ? s.perBox !== null : views[i]?.side.why))
    return { cost, plants, sides, hand, hours, full }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cost, a, b, hours, scrap])
}
type All = ReturnType<typeof useCost>

const Tag = () => <em className="example-tag">{EXAMPLE}</em>

const labels: Record<Common | Own, [label: string, unit: string, step: number]> = {
  need: ['Boxes needed per shift', '', 50], shifts: ['Shifts per day', '', 1], days: ['Days per year', '', 5], kwh: ['Price per kWh', '', 0.01], pace: ['Boxes per hour by hand', '', 10], rate: ['Cost per hour', '', 1],
  price: ['Price of the robot', '', 1000], tool: ['Tool', '', 500], install: ['Installation', '', 1000], years: ['Years of use', '', 1], care: ['Maintenance per year', '', 500], power: ['Average power', 'kW', 0.05], battery: ['Batteries per year', '', 500],
}
const SMALL: readonly string[] = ['kwh', 'power', 'years', 'shifts']
const shown = (v: number | undefined) => (v === undefined ? '' : v.toLocaleString('en-US', { maximumFractionDigits: 4 }))

/** One number that may be empty. What is no number, or is out of its range, is not taken, and it says why. */
export function CostField({ label, name, unit, step, range, small, value, example, onChange }: {
  label: string
  name: string
  unit: string
  step: number
  range: readonly [number, number, true?]
  small: boolean
  value: number | undefined
  example: boolean
  onChange: (v: number | undefined) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const id = useId()
  useEffect(() => {
    setDraft(null)
    setWrong(null)
  }, [value])
  const [low, high, full] = range
  const problem = (v: number | null | undefined) =>
    v === null ? 'This is no number.' : v === undefined ? null : v < low || v > high ? `Between ${shown(low)} and ${shown(high)}.` : full && !Number.isInteger(v) ? 'Only whole numbers.' : null
  const commit = () => {
    if (draft === null) return
    const v = parseNumber(draft, small)
    const no = problem(v)
    setWrong(no)
    if (no) return
    setDraft(null)
    if (v !== value) onChange(v!)
  }
  return (
    <label className="cost-field" data-example={example || undefined}>
      <span>
        {label}
        {unit && `, ${unit}`}
        {example && !wrong && <small id={id}>example</small>}
      </span>
      <input
        inputMode="decimal"
        aria-label={name}
        aria-invalid={wrong !== null}
        aria-describedby={wrong || example ? id : undefined}
        placeholder="empty"
        value={draft ?? shown(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          // The first Escape gives up what was typed, and only the next one closes the comparison.
          if (e.key === 'Escape' && draft !== null) {
            e.preventDefault()
            e.stopPropagation()
            setDraft(null)
            setWrong(null)
          }
          if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && value !== undefined && draft === null) {
            e.preventDefault()
            const next = Number((value + step * (e.key === 'ArrowUp' ? 1 : -1)).toFixed(6))
            onChange(Math.min(high, Math.max(low, next)))
          }
        }}
      />
      {wrong && <small id={id} role="alert">{wrong}</small>}
    </label>
  )
}

function Form({ all: { cost }, pair }: { all: All; pair: Pair<Doer> }) {
  const setCost = useCell((s) => s.setCost)
  const say = naming(useCompare((s) => s.cell?.line?.part.make !== 'metal'))
  const field = (who: Doer | null, f: Common | Own) => {
    const [label, unit, step] = labels[f]
    return (
      <CostField
        key={f} label={say(label)} name={who ? `${nameOf(who)}: ${label}` : say(label)} unit={unit} step={step} range={who ? OWN[f as Own] : COMMON[f as Common]} small={SMALL.includes(f)}
        value={who ? cost.robots[who]?.[f as Own] : cost.common[f as Common]} example={Boolean(cost.example?.includes(who ? `${who}.${f}` : f))} onChange={(v) => setCost(withField(cost, who, f, v))}
      />
    )
  }
  const robots = pair[0] === pair[1] ? [pair[0]] : pair
  const gaps = [missingFor(cost, null), ...robots.map((r) => missingFor(cost, r))].some((m) => m.length)
  const any = Object.keys(cost.common).length + Object.keys(cost.robots).length > 0
  return (
    <div className="cost-form">
      <div className="cost-bar">
        <div className="segmented" role="group" aria-label="Currency">
          {currencies.map((c) => (
            <button key={c} aria-pressed={cost.currency === c} onClick={() => setCost({ ...cost, currency: c })}>
              {{ EUR: 'Euro', SEK: 'Krona', USD: 'Dollar' }[c]}
            </button>
          ))}
        </div>
        {gaps && (
          <button className="button" onClick={() => setCost(withExamples(cost, robots))}>
            Fill in example numbers
          </button>
        )}
        {any && (
          <button className="link" onClick={() => setCost({ ...noCost, currency: cost.currency })}>
            Empty all fields
          </button>
        )}
        <p className="note-small">Type in your own numbers. An empty field is not zero, so type 0 where nothing is paid. Another currency does not change the numbers.</p>
      </div>
      <fieldset>
        <legend>For all</legend>
        {(['need', 'shifts', 'days', 'kwh'] as const).map((f) => field(null, f))}
      </fieldset>
      <fieldset>
        <legend>Work by hand</legend>
        {(['pace', 'rate'] as const).map((f) => field(null, f))}
      </fieldset>
      {robots.map((r) => (
        <fieldset key={r}>
          <legend>{nameOf(r)}, for one</legend>
          {ownOf(r).map((f) => field(r, f))}
        </fieldset>
      ))}
    </div>
  )
}

function Results({ all: { cost, sides, plants, hand }, views }: { all: All; views: Pair<View | null> }) {
  const say = naming(useCompare((s) => s.cell?.line?.part.make !== 'metal'))
  const example = usesExample(cost, views.flatMap((v) => (v ? [v.side.robot] : [])))
  return (
    <table className="cost-table">
      <caption>
        What it comes to {example && <Tag />}
      </caption>
      <thead>
        <tr>
          <td />
          {views.map((v, i) => <th key={i} scope="col">{v ? nameOf(v.side.robot) : '…'}</th>)}
          <th scope="col">By hand</th>
        </tr>
      </thead>
      <tbody>
        {costRows(cost, sides, plants, hand).map(([label, entries], n) => (
          <tr key={label}>
            <th scope="row">{say(label)}</th>
            {entries.map(([strong, small], i) => (
              <td key={i}>
                <strong>{!n && views[i]?.side.why ? 'Cannot do this' : strong}</strong>
                {small && <small>{small}</small>}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** What a humanoid may cost so that the work costs the same as with the arm, and as by hand. */
function BreakEven({ all: { cost, plants, sides, hand, hours }, pair }: { all: All; pair: Pair<Doer> }) {
  const example = usesExample(cost, pair)
  const arm = sides.find((s) => s && !isWalker(s.who))
  return plants.map((p) => {
    if (!p || !isWalker(p.who)) return null
    const lines = evenTexts(cost, p, hours, arm ?? undefined, hand)
    if (!lines.length) return null
    return (
      <section key={p.who} className="cost-even">
        <h4>
          Break-even price of {nameOf(p.who)} {example && <Tag />}
        </h4>
        {lines.map((l) => <p key={l}>{l}</p>)}
        <p className="note-small">The price of one robot at which a box costs the same. Tool, installation and the cost of running it stay as above. It is worked out with the average number of boxes{breaks(useCompare.getState().faults) ? ', breakdowns included' : ''}.</p>
      </section>
    )
  })
}

const [H, LEFT, RIGHT, TOP, FLOOR] = [250, 62, 92, 14, 214]
function Chart({ all: { cost, plants, hours }, pair }: { all: All; pair: Pair<Doer> }) {
  const say = naming(useCompare((s) => s.cell?.line?.part.make !== 'metal'))
  const [over, setOver] = useState<number | null>(null)
  const clip = useId()
  const need = cost.common.need
  const ways = useMemo(() => waysOf(cost, plants, hours), [cost, plants, hours])
  const scale = useMemo(() => (ways.length ? scaleOf(ways, need!) : null), [ways, need])
  const texts = useMemo(() => (scale ? cheaperTexts(ways, scale, the) : []), [ways, scale])
  if (!scale) return null
  const W = window.innerWidth > 860 ? 760 : Math.max(330, window.innerWidth - 24)
  const { right, step, top, up, digits } = scale
  const x = (n: number) => LEFT + (n / right) * (W - LEFT - RIGHT)
  const y = (v: number) => TOP + (1 - v / top) * (FLOOR - TOP)
  const side = (w: Way) => (w.who ? pair.indexOf(w.who) : 'hand')
  const at = over ?? need!
  const ends = ways.map((w) => ({ w, v: w.at(right), at: y(w.at(right)) })).sort((a, b) => a.at - b.at)
  for (let i = 1; i < ends.length; i++) ends[i].at = Math.max(ends[i].at, ends[i - 1].at + 18)
  for (let i = ends.length - 1, low = FLOOR; i >= 0; i--, low -= 18) ends[i].at = Math.min(ends[i].at, low)
  const words = ways.map((w) => `${perBoxMoney(w.at(at), cost.currency)} ${w.who ? `with ${robotsText(Math.max(1, Math.ceil(at / w.boxes! - 1e-9)), w.who)}` : 'by hand'}`)
  const ticks = (most: number, by: number) => Array.from({ length: Math.round(most / by) + 1 }, (_, k) => k * by)
  return (
    <section className="cost-chart">
      <h4>
        {say('Cost per box, by the boxes needed per shift')} {usesExample(cost, pair) && <Tag />}
      </h4>
      <p className="note-small" aria-live="off">{say(`At ${whole(at)} boxes: ${words.join(', ')}. A line jumps up where one more robot is needed.`)}</p>
      <svg
        viewBox={`0 0 ${W} ${H}`} role="img" aria-label={say(`Cost per box against the boxes needed per shift, up to ${whole(right)}. ${texts.join(' ')}`)}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOver(Math.round(Math.min(right, Math.max(1, ((((e.clientX - r.left) / r.width) * W - LEFT) / (W - LEFT - RIGHT)) * right)))) }}
        onPointerLeave={() => setOver(null)}
      >
        <clipPath id={clip}><rect x={LEFT} y={TOP - 2} width={W - LEFT - RIGHT} height={FLOOR - TOP + 4} /></clipPath>
        {ticks(top, up).map((v) => (
          <g key={v}>
            <line className="rise-grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} />
            <text x={LEFT - 7} y={y(v) + 4} textAnchor="end">{signed(v.toFixed(digits), cost.currency)}</text>
          </g>
        ))}
        {ticks(right, step).filter((_, k) => W > 500 || k % 2 === 0).map((n) => <text key={n} x={x(n)} y={FLOOR + 18} textAnchor="middle">{whole(n)}</text>)}
        <text x={x(right / 2)} y={H - 3} textAnchor="middle">{say('boxes needed per shift')}</text>
        <g clipPath={`url(#${clip})`}>
          {ways.map((w) => <path key={w.who ?? 'hand'} data-side={side(w)} d={`M${lineOf(w, scale).map(([n, v]) => `${x(n).toFixed(1)} ${Math.max(-400, y(v)).toFixed(1)}`).join('L')}`} />)}
        </g>
        {ways.flatMap((w) => {
          // Steps that are too close together would only be a grey mass of letters.
          if (w.boxes !== null && x(w.boxes) - x(0) < 24) return []
          return stepsOf(w, scale).map(({ need: n, cost: v, robots }) => {
            // On the other side of the step where the line of the moment would cross it.
            const near = x(at) > x(n) - 2 && x(at) < x(n) + 24
            return <text key={`${w.who} ${robots}`} className="cost-step" textAnchor={near ? 'end' : 'start'} x={x(n) + (near ? -3 : 3)} y={Math.max(TOP + 9, y(v) - 4)}>{robots}×</text>
          })
        })}
        <line className="rise-now" x1={x(at)} x2={x(at)} y1={TOP} y2={FLOOR} />
        {ways.map((w) => w.at(at) <= top && <circle key={w.who ?? 'hand'} data-side={side(w)} cx={x(at)} cy={y(w.at(at))} r={4} />)}
        {ends.map(({ w, at }) => <text key={w.who ?? 'hand'} className="rise-name" x={W - RIGHT + 9} y={at + 4}>{w.who ? nameOf(w.who) : 'By hand'}</text>)}
      </svg>
      <ul>{texts.map((t) => <li key={t}>{say(t)}</li>)}</ul>
      <p className="note-small">2× means that two robots are needed from there on, 3× three, and so on.</p>
    </section>
  )
}

/** Breakdowns of the comparison are not in the cell, so a link or the PDF would show another cost. */
function Kept(): ReactNode {
  const [faults, every] = [useCompare((s) => s.faults), useCompare((s) => s.every)]
  const line = useCell((s) => s.line)
  const setLine = useCell((s) => s.setLine)
  const same = JSON.stringify({ ...faults, shift: 0 }) === JSON.stringify({ ...line?.faults, shift: 0 }) && (every === null || every === line?.belt.interval)
  if (!line || same) return null
  return (
    <p className="cost-kept">
      The breakdowns{every !== null ? ' and the time between two boxes' : ''} of this comparison are not in your cell. A link, a file and the PDF take those of the cell.{' '}
      <button className="link" onClick={() => { const { faults: _, ...rest } = line; setLine({ ...rest, belt: { ...rest.belt, interval: every ?? rest.belt.interval }, ...(faults && { faults }) }) }}>
        Keep them in the cell
      </button>
    </p>
  )
}

export function CostPart({ views, pair, all }: { views: Pair<View | null>; pair: Pair<Doer>; all: All }) {
  const say = naming(useCompare((s) => s.cell?.line?.part.make !== 'metal'))
  const faults = useCompare((s) => s.faults)
  const { cost, sides, hand, hours } = all
  const there = sides.filter((s) => s !== null)
  const sentence = costSentence(cost, there, hand)
  const problem = problemOf(cost, hours)
  const able = pair.filter((_, i) => !views[i]?.side.why)
  const missing = [...missingFor(cost, null), ...able.flatMap((r) => missingFor(cost, r))]
  const any = Object.keys(cost.common).length + Object.keys(cost.robots).length > 0
  return (
    <section className="cost" aria-label="Cost and payback">
      <h3>Cost and payback</h3>
      <p className="cost-head">
        {sentence ? say(sentence) : any ? 'Some numbers are missing, so there is no result yet.' : 'Nothing is filled in. This app knows no prices: you type in your own.'} {sentence && usesExample(cost, pair) && <Tag />}
      </p>
      <details>
        <summary>Numbers and results</summary>
        <Form all={all} pair={pair} />
        {problem && <p className="cost-missing" role="status">{problem}</p>}
        {any && missing.length > 0 && <p className="cost-missing" role="status">{say(missingText(missing))}</p>}
        {any && (
          <>
            <Results all={all} views={views} />
            <Kept />
            <BreakEven all={all} pair={pair} />
            <Chart all={all} pair={pair} />
          </>
        )}
        <ul className="cost-method note-small">
          {costMethod(breaks(faults)).map((t) => <li key={t}>{say(t)}</li>)}
        </ul>
      </details>
    </section>
  )
}
