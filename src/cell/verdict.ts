/**
 * What a comparison says in words. Every sentence is made from the numbers of the two runs, and
 * from nothing else: who puts down more, and which part of the time for one box makes most of the
 * difference. The same rules hold for both sides, whoever they are.
 */
import { isWalker } from './compare.ts'
import type { Doer } from './compare.ts'
import type { Use } from './split.ts'

export interface Told {
  who: Doer
  name: string
  /** Why it cannot do the job, or null. */
  why: string | null
  /** Boxes in the whole run, seconds of the run for each, and what they are made of. */
  boxes: number
  seconds: number
  of: Record<Use, number>
  /** It waits because no more boxes come. */
  starved: boolean
}
export interface Verdict {
  /** One sentence with the numbers and the main reason. */
  head: string
  /** The numbers behind the reason. */
  more: string
}

const whole = (n: number) => n.toLocaleString('en-US')
const s = (v: number) => `${v.toFixed(1)} s`
/** Apollo is a name, the others are models. */
export const the = ({ who, name }: Pick<Told, 'who' | 'name'>) => (who === 'apollo' ? name : `the ${name}`)
/** At the beginning of a sentence. */
export const The = (t: Pick<Told, 'who' | 'name'>) => the(t).replace(/^t/, 'T')
export const perHour = (t: Pick<Told, 'boxes' | 'seconds'>) => (t.boxes ? 3600 / t.seconds : 0)
const rate = (t: Told) => perHour(t).toFixed(1)

type Group = 'way' | 'hands' | 'wait' | 'battery' | 'change'
const groups: Record<Group, readonly Use[]> = { way: ['walk', 'turn', 'move'], hands: ['lift', 'grip'], wait: ['wait'], battery: ['battery'], change: ['change'] }
const take = (t: Told, g: Group) => groups[g].reduce((sum, u) => sum + t.of[u], 0)
/** Less than this share apart counts as about the same. The times are estimates. */
const SAME = 0.01

/** The part of the time for one box that the slower one needs most more of. */
export function mainReason(slow: Told, fast: Told): Group {
  const more = (g: Group) => take(slow, g) - take(fast, g)
  return (Object.keys(groups) as Group[]).reduce((best, g) => (more(g) > more(best) + 1e-9 ? g : best))
}

/** The same words for steel blocks, which are no boxes. */
export const naming = (boxes: boolean) => (text: string) => (boxes ? text : text.replace(/\bbox\b/g, 'part').replace(/\bboxes\b/g, 'parts').replace(/\bBoxes\b/g, 'Parts'))

export function verdict(pair: readonly [Told, Told], hours: number, boxes = true): Verdict {
  const { head, more } = inBoxes(pair, hours)
  const say = naming(boxes)
  return { head: say(head), more: say(more) }
}
function inBoxes(pair: readonly [Told, Told], hours: number): Verdict {
  const [a, b] = pair
  const long = `In ${hours} h`
  const able = pair.filter((t) => !t.why)
  if (able.length === 0) return { head: `Neither ${the(a)} nor ${the(b)} can do this job here.`, more: '' }
  if (able.length === 1) {
    const [can, not] = a.why ? [b, a] : [a, b]
    return { head: `Only ${the(can)} can do this job here: ${whole(can.boxes)} boxes in ${hours} h, ${rate(can)} per hour. ${The(not)} cannot.`, more: '' }
  }
  const numbers = `${long} ${the(a)} puts down ${whole(a.boxes)} boxes and ${the(b)} ${whole(b.boxes)}, which is ${rate(a)} and ${rate(b)} per hour`
  const [fast, slow] = a.boxes >= b.boxes ? [a, b] : [b, a]
  if (!slow.boxes) return { head: `${numbers}.`, more: '' }
  if (fast.boxes - slow.boxes <= SAME * fast.boxes) {
    return { head: `${numbers}: about the same.`, more: a.starved && b.starved ? `Both wait for boxes, so the conveyor sets the pace and not ${the(a)} or ${the(b)}.` : '' }
  }
  const why = mainReason(slow, fast)
  const [x, y] = [take(slow, why), take(fast, why)]
  const [feet, stays] = [isWalker(slow.who), !isWalker(fast.who)]
  const of = `of the ${s(slow.seconds)} that it needs for one`
  const told: Record<Group, [string, string]> = {
    way:
      feet && stays
        ? [`${the(slow)} walks there and back for each box`, `Walking and turning take ${s(x)} ${of}. ${The(fast)} reaches both places from where it stands, and moves for ${s(y)} per box.`]
        : feet
          ? [`${the(slow)} walks and turns for longer with each box`, `Walking and turning take ${the(slow)} ${s(x)} per box and ${the(fast)} ${s(y)}.`]
          : [`${the(slow)} needs longer for its movements`, `${The(slow)} moves for ${s(x)} per box and ${the(fast)} ${isWalker(fast.who) ? 'is on its way for' : 'for'} ${s(y)}.`],
    hands: [`${the(slow)} needs longer to pick boxes up and put them down`, `That takes ${the(slow)} ${s(x)} per box and ${the(fast)} ${s(y)}.`],
    wait: [slow.starved ? `no more boxes come for ${the(slow)}` : `${the(slow)} waits longer`, `${The(slow)} waits ${s(x)} per box and ${the(fast)} ${s(y)}.`],
    battery: [`${the(slow)} loses more time to its battery`, `That is ${s(x)} per box, and ${s(y)} for ${the(fast)}.`],
    change: [`${the(slow)} waits longer for an empty pallet`, `That is ${s(x)} per box, and ${s(y)} for ${the(fast)}.`],
  }
  return { head: `${numbers}, mainly because ${told[why][0]}.`, more: told[why][1] }
}
