/** Lines that the tests share, and a second check of a run that uses none of the planner's shortcuts. */
import { expect } from 'vitest'
import { planLine } from '../src/cell/acts.ts'
import type { Kit, LineInput } from '../src/cell/acts.ts'
import { isFree, itemsOverlap, loadCorners, obstacles, poseHits } from '../src/cell/check.ts'
import type { Item } from '../src/cell/items.ts'
import { lineFrame, timingOf } from '../src/cell/lineFrame.ts'
import type { LineFrame } from '../src/cell/lineFrame.ts'
import { simulate } from '../src/cell/production.ts'
import type { Run } from '../src/cell/production.ts'
import { solid } from '../src/collision/arm.ts'
import { add, quatFromAxisAngle, rotate, toRad } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'

export function goodLine(input: LineInput): Kit {
  const r = planLine(input)
  if (!r.ok) throw new Error(r.why)
  return r.kit
}
export const runOf = (kit: Kit, seconds: number): Run => simulate(timingOf(kit), seconds)

const STAND = 0.5
/** Goes through a stretch of a run as it is shown, and checks what the eye would check. */
export function auditLine(input: LineInput, kit: Kit, run: Run, from: number, to: number, dt = 0.05) {
  const { line, place, robot } = input
  let before: LineFrame | null = null
  const seen = { raw: 0, finished: 0, doors: 0, inMachine: 0, carried: 0, frames: 0 }
  const back = quatFromAxisAngle([0, 0, 1], -toRad(place.turn))
  for (let t = from; t <= to; t += dt) {
    const f = lineFrame(kit, run, line, t)
    seen.frames++
    const parts = f.items.filter((i) => i.id.startsWith('part-'))
    const fixed = f.items.filter((i) => !i.id.startsWith('part-'))
    const held = f.held && parts.find((i) => i.id === f.held!.id)!
    // The arm, with what it holds, touches nothing. The part between the closing fingers is the exception.
    const near = parts.filter((p) => p !== held && p.id !== f.touching)
    const load = f.held && (() => {
      const local = (p: Vec3): Vec3 => rotate(back, [p[0] - place.x, p[1] - place.y, p[2] - STAND])
      const { pos, quat } = f.held!
      return solid(loadCorners(held!.size).map((c) => local(add(pos, rotate(quat, c)))))
    })()
    const hits = poseHits(robot, f.joints, f.grip, obstacles(place, [...fixed, ...near]), load, 0, input.hand)
    expect(isFree(hits), `arm at ${t.toFixed(2)} s: ${JSON.stringify(hits)}`).toBe(true)
    // With the door anywhere but fully open, the arm is even clear of a shut door.
    const machine = fixed.find((i) => i.id === line.machine)
    if (machine && machine.door! < 1) {
      seen.doors++
      expect(f.now.arm.why, `at ${t}`).not.toBe('act')
      expect(poseHits(robot, f.joints, f.grip, obstacles(place, [{ ...machine, door: 0 }])).items).toEqual([])
      expect(f.held).toBe(null)
    }
    // Parts never stand inside each other or inside anything else.
    parts.forEach((a, i) => {
      if (a === held) return
      for (const b of [...parts.slice(i + 1), ...fixed]) if (b !== held) expect(itemsOverlap(a, b), `${a.id} and ${b.id} at ${t.toFixed(2)} s`).toBe(false)
    })
    if (f.inside) seen.inMachine++
    if (f.held) seen.carried++
    for (const p of parts) if (p.stage) seen[p.stage]++
    // Nothing jumps: a part appears only where it comes into the cell, and leaves only where it goes out.
    if (before) {
      for (const p of parts) {
        const was = before.items.find((i) => i.id === p.id)
        if (was) expect(Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z), `${p.id} at ${t.toFixed(2)} s`).toBeLessThan(2.1 * dt + 0.002)
        if (was?.stage === 'raw' && p.stage === 'finished') expect(before.inside?.id, 'only the machine finishes a part').toBe(p.id)
        if (was?.stage === 'finished') expect(p.stage).toBe('finished')
        if (!was) expect(comes(line.from, f, p), `${p.id} appears at ${t.toFixed(2)} s`).toBe(true)
      }
      const q = before.joints
      f.joints.forEach((v, j) => expect(Math.abs(v - q[j]), `joint ${j + 1} at ${t.toFixed(2)} s`).toBeLessThan(4.5 * dt))
    }
    before = f
  }
  return seen
}
function comes(from: string, f: LineFrame, p: Item): boolean {
  const on = f.items.find((i) => i.id === from)!
  if (on.kind === 'mir') return true // together with the mobile robot, see the tests
  const a = toRad(on.turn)
  return (p.x - on.x) * Math.cos(a) + (p.y - on.y) * Math.sin(a) < -on.size[0] / 2 + p.size[0] / 2 + p.size[1] / 2 + 0.05
}
