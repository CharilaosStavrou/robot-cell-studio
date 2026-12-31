import { describe, expect, it } from 'vitest'
import { lowestPoint, toolPose } from '../src/kinematics/fk.ts'
import { jointsAtLimit, solveTarget } from '../src/kinematics/ik.ts'
import { distance, norm, rotationError } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import type { RobotModel } from '../src/kinematics/model.ts'
import { models, robotIds } from '../src/robots/models.ts'

let s = 99
const random = () => {
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0
  return s / 2 ** 32
}
const randomPose = (m: RobotModel) =>
  m.joints.map(({ min, max }) => Math.max(min, -3) + (Math.min(max, 3) - Math.max(min, -3)) * random())
const withinLimits = (m: RobotModel, q: number[]) =>
  q.every((v, i) => v >= m.joints[i].min && v <= m.joints[i].max)

describe.each(robotIds)('%s inverse kinematics', (id) => {
  const model = models[id]

  it('starts with the tool pointing straight down in front of the robot', () => {
    const tool = toolPose(model, model.ready)
    const down = rotationError([0, 0, 0, 1], tool.quat)
    expect(Math.abs(norm(down) - Math.PI)).toBeLessThan(0.02)
    expect(tool.pos[0]).toBeGreaterThan(0.3)
    expect(Math.abs(tool.pos[1])).toBeLessThan(0.2)
    expect(lowestPoint(model, model.ready)).toBeGreaterThan(0)
  })

  it('reaches poses that are known to be reachable, inside the joint limits', () => {
    let ok = 0
    const N = 60
    for (let i = 0; i < N; i++) {
      const target = toolPose(model, randomPose(model))
      // The angle is locked, so another posture is taken where the current one cannot hold it.
      const r = solveTarget(model, model.ready, target, true)
      expect(withinLimits(model, r.q)).toBe(true)
      if (r.status === 'angle-locked') continue
      // Whatever the status says must be true of the returned pose.
      const got = toolPose(model, r.q)
      expect(distance(got.pos, target.pos)).toBeCloseTo(r.gap, 6)
      expect(r.status).not.toBe('out-of-reach')
      if (r.status === 'ok') {
        ok++
        expect(r.gap).toBeLessThan(2e-4)
        expect(norm(rotationError(got.quat, target.quat))).toBeLessThan(2.1e-3)
      }
    }
    expect(ok / N).toBeGreaterThan(0.9)
  })

  it('follows a drag in small steps without jumping', () => {
    let q = model.ready.slice()
    const start = toolPose(model, q)
    for (let i = 1; i <= 100; i++) {
      const a = (i / 100) * 2 * Math.PI
      const pos: Vec3 = [
        start.pos[0] - 0.1 + 0.1 * Math.cos(a),
        start.pos[1] + 0.1 * Math.sin(a),
        start.pos[2] + 0.05 * Math.sin(2 * a),
      ]
      const r = solveTarget(model, q, { pos, quat: start.quat })
      expect(r.status).toBe('ok')
      expect(Math.max(...r.q.map((v, k) => Math.abs(v - q[k])))).toBeLessThan(0.2)
      q = r.q
    }
  })

  it('says "out of reach" for a far target and stretches toward it', () => {
    const quat = toolPose(model, model.ready).quat
    const r = solveTarget(model, model.ready, { pos: [2, 0, model.reach.center[2]], quat })
    expect(r.status).toBe('out-of-reach')
    expect(withinLimits(model, r.q)).toBe(true)
    // It cannot do better than the measured reach, and should come close to it.
    expect(r.gap).toBeGreaterThan(2 - model.reach.radius - 1e-3)
    expect(r.gap).toBeLessThan(2 - model.reach.radius + 0.05)
  })

  it('never puts the flange beyond the measured reach', () => {
    for (let i = 0; i < 3000; i++) {
      const d = distance(toolPose(model, randomPose(model)).pos, model.reach.center)
      expect(d).toBeLessThanOrEqual(model.reach.radius + 1e-6)
    }
  })

  it('tilts near the edge of reach, or stays put when the angle is locked', () => {
    const start = toolPose(model, model.ready)
    const pos: Vec3 = [model.reach.radius * 0.985, 0, model.reach.center[2]]
    const target = { pos, quat: start.quat }
    const free = solveTarget(model, model.ready, target)
    expect(free.status).toBe('tilted')
    expect(free.gap).toBeLessThan(2e-4)
    expect(free.tilt).toBeGreaterThan(0.1)
    const locked = solveTarget(model, model.ready, target, true)
    expect(locked.status).toBe('angle-locked')
    expect(locked.q).toEqual(model.ready)
  })

  it('reports joints that rest on a limit', () => {
    const q = model.joints.map((j) => (j.min + j.max) / 2)
    q[1] = model.joints[1].max
    expect(jointsAtLimit(model, q)).toEqual([1])
  })
})

/** Milliseconds that the processor has worked for this test. Other programs do not count. */
const worked = () => (process.cpuUsage().user + process.cpuUsage().system) / 1000
it('solves fast enough to run on every mouse move', () => {
  for (const id of robotIds) {
    const model = models[id]
    const start = toolPose(model, model.ready)
    const t = worked()
    for (let i = 0; i < 50; i++) {
      solveTarget(model, model.ready, { pos: [start.pos[0], start.pos[1] + i * 0.002, start.pos[2]], quat: start.quat })
    }
    expect((worked() - t) / 50).toBeLessThan(8)
  }
})
