/** What a comparison says: the sums behind the time for one box, the sentences made from them, and when the conveyor decides. */
import { describe, expect, it } from 'vitest'
import { Cover, SQUARE } from '../src/cell/cover.ts'
import { solid } from '../src/collision/arm.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { mainReason, verdict } from '../src/cell/verdict.ts'
import type { Told } from '../src/cell/verdict.ts'
import { uses } from '../src/cell/split.ts'
import type { Use } from '../src/cell/split.ts'

const told = (who: Told['who'], name: string, of: Partial<Record<Use, number>>, more: Partial<Told> = {}): Told => {
  const all = Object.fromEntries(uses.map((u) => [u, of[u] ?? 0])) as Record<Use, number>
  const seconds = Object.values(all).reduce((a, b) => a + b, 0)
  return { who, name, why: null, seconds, boxes: Math.floor(28800 / seconds), of: all, starved: false, ...more }
}
const arm = told('ur10e', 'UR10e', { move: 10, grip: 0.5, change: 7.5 })
const apollo = told('apollo', 'Apollo', { walk: 22, turn: 16, lift: 10, change: 7.5, battery: 0.5 })
const g1 = told('g1', 'G1', { walk: 20, turn: 15, lift: 10, change: 7.5, battery: 1 })

describe('the sentence at the top', () => {
  it('gives the numbers of both and the main reason', () => {
    // 28,800 s over 18 s are 1,600 boxes, over 56 s they are 514. 3,600 s over 18 s are 200 per hour, over 56 s 64.3.
    expect(verdict([arm, apollo], 8)).toEqual({
      head: 'In 8 h the UR10e puts down 1,600 boxes and Apollo 514, which is 200.0 and 64.3 per hour, mainly because Apollo walks there and back for each box.',
      more: 'Walking and turning take 38.0 s of the 56.0 s that it needs for one. The UR10e reaches both places from where it stands, and moves for 10.0 s per box.',
    })
  })
  it('says the same whichever side they stand on', () => {
    const { head, more } = verdict([apollo, arm], 8)
    expect(head).toBe('In 8 h Apollo puts down 514 boxes and the UR10e 1,600, which is 64.3 and 200.0 per hour, mainly because Apollo walks there and back for each box.')
    expect(more).toBe(verdict([arm, apollo], 8).more)
  })
  it('names the part that differs most, whoever it speaks for or against', () => {
    expect(mainReason(apollo, arm)).toBe('way')
    // An arm that is slower is told so in the same way.
    const slowArm = told('ur5e', 'UR5e', { move: 70, grip: 0.5, change: 7.5 })
    expect(verdict([slowArm, apollo], 8).head).toMatch(/mainly because the UR5e needs longer for its movements\.$/)
    const empty = told('apollo', 'Apollo', { walk: 5, turn: 5, lift: 3, change: 7.5, battery: 30 })
    expect(verdict([arm, empty], 8).head).toMatch(/mainly because Apollo loses more time to its battery\.$/)
    const hands = told('apollo', 'Apollo', { walk: 5, turn: 5, lift: 30, change: 7.5 })
    expect(verdict([arm, hands], 8).head).toMatch(/mainly because Apollo needs longer to pick boxes up and put them down\.$/)
    const waits = told('ur10e', 'UR10e', { move: 10, grip: 0.5, change: 7.5, wait: 60 }, { starved: true })
    expect(verdict([waits, apollo], 8).head).toMatch(/mainly because no more boxes come for the UR10e\.$/)
  })
  it('between two humanoids gives the times of both', () => {
    expect(verdict([g1, apollo], 8)).toEqual({
      head: 'In 8 h the G1 puts down 538 boxes and Apollo 514, which is 67.3 and 64.3 per hour, mainly because Apollo walks and turns for longer with each box.',
      more: 'Walking and turning take Apollo 38.0 s per box and the G1 35.0 s.',
    })
  })
  it('calls a difference below one in a hundred about the same', () => {
    const like = told('g1', 'G1', { walk: 22.2, turn: 16, lift: 10, change: 7.5, battery: 0.5 })
    expect(verdict([apollo, like], 8).head).toMatch(/: about the same\.$/)
    expect(verdict([{ ...apollo, starved: true }, { ...like, starved: true }], 8).more).toMatch(/the conveyor sets the pace/)
  })
  it('says who can do it when only one can, and when nobody can', () => {
    expect(verdict([arm, { ...apollo, why: 'Too high.', boxes: 0 }], 8).head).toBe('Only the UR10e can do this job here: 1,600 boxes in 8 h, 200.0 per hour. Apollo cannot.')
    expect(verdict([{ ...arm, why: 'Too heavy.', boxes: 0 }, apollo], 8).head).toBe('Only Apollo can do this job here: 514 boxes in 8 h, 64.3 per hour. The UR10e cannot.')
    expect(verdict([{ ...arm, why: 'a' }, { ...apollo, why: 'b' }], 8).head).toBe('Neither the UR10e nor Apollo can do this job here.')
  })
  it('speaks of parts when they are no boxes', () => {
    const { head, more } = verdict([arm, apollo], 8, false)
    expect(head).toMatch(/^In 8 h the UR10e puts down 1,600 parts and .* for each part\.$/)
    expect(head + more).not.toMatch(/box/)
  })
  it('never praises anybody', () => {
    const all = [arm, apollo, g1].flatMap((a) => [arm, apollo, g1].filter((b) => b !== a).map((b) => verdict([a, b], 8))).map((v) => v.head + v.more).join(' ')
    expect(all).not.toMatch(/better|best|advantage|flexible|only \d|even|wins/i)
  })
})

describe('the floor that is covered', () => {
  const block = (x0: number, x1: number, y0: number, y1: number) => solid([x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [0, 1].map((z): Vec3 => [x, y, z]))))
  it('is the area of a block, and things on top of each other count once', () => {
    const c = new Cover()
    c.add([block(0, 1, 0, 0.5)])
    expect(c.area).toBeCloseTo(0.5, 9)
    c.add([block(0, 1, 0, 0.5), block(0.5, 1, 0, 0.5)])
    expect(c.area).toBeCloseTo(0.5, 9)
    c.add([block(0.5, 1.5, 0, 0.5)])
    expect(c.area).toBeCloseTo(0.75, 9)
  })
  it('comes close to the real area of a circle and of something turned', () => {
    const c = new Cover()
    c.add([solid(Array.from({ length: 64 }, (_, k): Vec3 => [1.013 + Math.cos((k * Math.PI) / 32), -2.007 + Math.sin((k * Math.PI) / 32), 0]))])
    expect(Math.abs(c.area - Math.PI)).toBeLessThan(0.05)
    const d = new Cover()
    const [u, v] = [Math.cos(0.6), Math.sin(0.6)]
    d.add([solid([[0, 0], [1.2, 0], [1.2, 0.8], [0, 0.8]].map(([x, y]): Vec3 => [x * u - y * v, x * v + y * u, 0]))])
    expect(Math.abs(d.area - 0.96)).toBeLessThan(0.03)
  })
  it('does not change with the last digit', () => {
    const at = (e: number) => {
      const c = new Cover()
      c.add([block(SQUARE / 2 + e, 1.025 + e, 0.025 - e, 0.475 - e)])
      return c.area
    }
    expect(new Set([0, 1e-13, -1e-13].map(at)).size).toBe(1)
  })
})
