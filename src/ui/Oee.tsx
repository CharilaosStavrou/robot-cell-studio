/** The OEE of the one robot that does the line: its three factors, a bar from the planned time down to good boxes, and the biggest loss. */
import { losses } from '../cell/losses.ts'
import { biggestLoss, lossWords, oeeOf } from '../cell/oee.ts'
import type { Loss, Times } from '../cell/losses.ts'
import './oee.css'

/** One digit behind the point, as everywhere for OEE. */
export const pct1 = (share: number) => `${(share * 100).toFixed(1)}%`
/** Minutes, with a digit behind the point where that is worth a look. */
export const mins = (seconds: number) => {
  const m = seconds / 60
  return `${m >= 100 ? Math.round(m) : Number(m.toFixed(1))} min`
}
export const OWN_BEST = 'OEE compares a robot with its own best, not with another robot.'

/** One sentence on what costs most. */
export function lossText(times: Times, what = 'boxes'): string {
  const most = biggestLoss(times)
  if (!most) return `Nothing is lost: it makes good ${what} all the time.`
  const text = `The biggest loss is ${lossWords[most].text}: ${mins(times.lost[most])} of ${mins(times.planned)}.`
  return most === 'wait' ? `${text} It waits for something to take, or for a free place to put it.` : text
}

/** From the planned time down to good boxes. Every row begins where the one before has ended. */
export function LossBar({ times, name, what = 'boxes' }: { times: Times; name: string; what?: string }) {
  const { planned, good, lost } = times
  const rows = losses.filter((l) => lost[l] >= 3)
  let left = planned
  const row = (key: Loss | 'planned' | 'good', label: string, of: string | null, from: number, seconds: number) => (
    <tr key={key} data-row={key}>
      <th scope="row">{label}</th>
      <td className="loss-bar" aria-hidden>
        <i data-loss={key} style={{ left: `${(Math.max(0, from) / planned) * 100}%`, width: `${(seconds / planned) * 100}%` }} title={of ? `${of}: ${label.toLowerCase()}` : undefined} />
      </td>
      <td className="loss-time">
        {key !== 'planned' && key !== 'good' && '− '}
        {mins(seconds)}
      </td>
    </tr>
  )
  return (
    <table className="loss" aria-label={`From the planned time of ${name} to good ${what}`}>
      <tbody>
        {row('planned', 'Planned', null, 0, planned)}
        {rows.map((l) => {
          left -= lost[l]
          return row(l, lossWords[l].label, lossWords[l].of, left, lost[l])
        })}
        {row('good', `Good ${what}`, null, 0, good)}
      </tbody>
    </table>
  )
}

/** The three factors, and what they come to. */
export function Factors({ times }: { times: Times }) {
  const { availability, performance, quality, oee } = oeeOf(times)
  return (
    <p className="factors">
      <strong>{pct1(oee)}</strong>
      <span>
        = availability {pct1(availability)} × performance {pct1(performance)} × quality {pct1(quality)}
      </span>
    </p>
  )
}

/** In the production panel. */
export function OeePart({ times, name, shifts, what }: { times: Times; name: string; shifts: number | null; what: string }) {
  return (
    <section className="neck oee" aria-label="OEE">
      <h3>OEE of {name}{shifts ? `, average of ${shifts} shifts` : ''}</h3>
      <Factors times={times} />
      <LossBar times={times} name={name} what={what} />
      <p>{lossText(times, what)}</p>
      <p className="note-small">
        {OWN_BEST} Its best is {times.ideal.toFixed(1)} s for one {what === 'boxes' ? 'box' : 'part'}: its own average without any waiting.
      </p>
    </section>
  )
}
