/**
 * Can this arm pick this part? One check for the whole app: the payload bar, the marks on
 * parts, "Which robot fits?" and, later, the tasks all ask `checkPart`.
 *
 * It compares rated values only. Centre of gravity, speed and acceleration are not covered.
 */
import { catalog, gripperSpecs, handWeight, vacuumSpecs } from '../robots/catalog.ts'
import { VACUUM } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import { weightOf } from './items.ts'
import type { Item } from './items.ts'

/** Up to this share of the rated payload the bar is green. */
export const COMFORT = 0.8
const EPS = 1e-9

export type LoadLevel = 'green' | 'amber' | 'red'
export interface LoadProblem {
  what: 'arm' | 'grip-weight' | 'grip-width' | 'no-gripper' | 'unverified'
  /** For the mark on the part. */
  short: string
  text: string
}
export interface PartCheck {
  /** False means: not pickable, and `problems` says why. */
  ok: boolean
  problems: LoadProblem[]
  /** Gripper and part together, in kilograms. */
  load: number
  /** Rated payload of the arm, or null when it could not be verified. */
  payload: number | null
  /** Load divided by payload. */
  share: number | null
  level: LoadLevel
  /** One sentence about the load on the arm. */
  text: string
}

/** Rounds to 0.1 kg, or finer when that would hide on which side of the limit a value is. */
export function kg(value: number, limit?: number): string {
  for (let digits = 1; digits < 4; digits++) {
    const shown = Number(value.toFixed(digits))
    const honest = limit === undefined || Math.abs(value - limit) < EPS || Math.sign(shown - limit) === Math.sign(value - limit)
    if (honest && (shown > 0 || value <= 0)) return `${shown} kg`
  }
  return `${value.toFixed(4)} kg`
}
export const percent = (share: number) => `${Math.ceil(share * 100 - 1e-6)}%`

/** Is a side this long narrower than the open gripper? */
export const fitsFingers = (metres: number) => metres * 1000 < gripperSpecs.stroke.value - EPS

export function checkPart(part: Pick<Item, 'size' | 'weight'>, robot: RobotId, gripper = true, hand?: Hand): PartCheck {
  const weight = weightOf(part)
  const load = weight + (gripper ? handWeight(hand) : 0)
  const payload = catalog[robot].specs.payload?.value ?? null
  const share = payload === null ? null : load / payload
  const level: LoadLevel = share === null || share > 1 + EPS ? 'red' : share > COMFORT + EPS ? 'amber' : 'green'
  const problems: LoadProblem[] = []
  const including = gripper ? ', including the gripper' : ''

  let text: string
  if (payload === null || share === null) {
    text = `The payload of the ${catalog[robot].name} is not verified, so this cannot be checked.`
    problems.push({ what: 'unverified', short: 'Not verified', text })
  } else {
    const amounts = `${kg(load, payload)} of ${kg(payload)}${including}`
    text = `${level === 'red' ? 'Too heavy' : level === 'amber' ? 'Close to the limit' : 'Within the payload'}: ${amounts}`
    if (level === 'red') problems.push({ what: 'arm', short: 'Too heavy', text })
  }
  if (!gripper) {
    problems.push({ what: 'no-gripper', short: 'No gripper', text: 'The arm has no gripper to pick this with.' })
  } else if (hand) {
    const { payload: holds } = vacuumSpecs
    if (weight > holds.value + EPS) {
      problems.push({ what: 'grip-weight', short: 'Too heavy', text: `Too heavy for the gripper: the part weighs ${kg(weight, holds.value)}, and the vacuum gripper is rated for ${kg(holds.value)}` })
    }
    const narrow = Math.min(part.size[0], part.size[1])
    if (narrow < VACUUM.least - EPS) {
      problems.push({ what: 'grip-width', short: 'Too narrow', text: `Too narrow for the gripper: the top is ${Math.round(narrow * 1000)} mm wide, and the cups in the middle need ${VACUUM.least * 1000} mm` })
    }
  } else {
    const { payload: holds, stroke } = gripperSpecs
    if (weight > holds.value + EPS) {
      problems.push({
        what: 'grip-weight',
        short: 'Too heavy',
        text: `Too heavy for the gripper: the part weighs ${kg(weight, holds.value)}, and the 2F-85 holds ${kg(holds.value)}`,
      })
    }
    // The gripper comes from above, so it can close across the width or the depth.
    const narrow = Math.min(part.size[0], part.size[1])
    if (!fitsFingers(narrow)) {
      problems.push({
        what: 'grip-width',
        short: 'Too wide',
        text: `Too wide for the gripper: the narrower side is ${Math.round(narrow * 1000)} mm, and the fingers open ${stroke.value} mm`,
      })
    }
  }
  return { ok: problems.length === 0, problems, load, payload, share, level, text }
}
