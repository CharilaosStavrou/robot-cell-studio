import { afterAll, describe, expect, it } from 'vitest'
import { toolPose } from '../src/kinematics/fk.ts'
import { POSTURE_CHANGE, solveTarget } from '../src/kinematics/ik.ts'
import { distance, toDeg } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { models, robotIds } from '../src/robots/models.ts'

/** Straight drags of 1.1 m and back, in steps of 9 mm. They cross the edge of reach and the robot's own base. */
const PATHS: Record<string, Vec3> = {
  outward: [1, 0, 0],
  up: [0, 0, 1],
  sideways: [0, 1, 0],
  'through the base': [-1, 0, 0],
  down: [0.2, 0, -1],
  'across the back': [-0.6, 0.7, 0.4],
}
const STEPS = 120
const LENGTH = 1.1

const table: string[] = []
afterAll(() => {
  console.log(['Largest joint change between two steps of a long drag:', ...table].join('\n'))
})

describe.each(robotIds)('%s on long drags', (id) => {
  const model = models[id]
  const start = toolPose(model, model.ready)

  it.each(Object.keys(PATHS))('keeps its posture while dragged %s', (name) => {
    let q = model.ready.slice()
    let kept = 0
    const changes: number[] = []
    for (let i = 0; i <= 2 * STEPS; i++) {
      const k = ((i <= STEPS ? i : 2 * STEPS - i) / STEPS) * LENGTH
      const pos = start.pos.map((v, a) => v + PATHS[name][a] * k) as Vec3
      const before = distance(toolPose(model, q).pos, pos)
      const r = solveTarget(model, q, { pos, quat: start.quat })
      const jump = Math.max(...r.q.map((v, a) => Math.abs(v - q[a])))
      if (r.postureChanged) {
        changes.push(jump)
        // It may only happen when nothing close by gets the tool there.
        expect(jump).toBeGreaterThan(POSTURE_CHANGE)
      } else {
        kept = Math.max(kept, jump)
        expect(jump).toBeLessThanOrEqual(POSTURE_CHANGE * Math.max(1, Math.ceil(before / 0.02)))
      }
      q = r.q
    }
    // A dead end can force one change on the way out and one on the way back, not a flicker.
    expect(changes.length).toBeLessThanOrEqual(2)
    table.push(
      `${id.padEnd(9)} ${name.padEnd(17)} ${toDeg(kept).toFixed(0).padStart(3)} deg` +
        (changes.length ? `   posture changes: ${changes.map((c) => `${toDeg(c).toFixed(0)} deg`).join(', ')}` : ''),
    )
  })
})
