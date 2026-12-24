import { existsSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { toolPose } from '../src/kinematics/fk.ts'
import { distance, rotate } from '../src/kinematics/math.ts'
import { catalog, extras } from '../src/robots/catalog.ts'
import { models, robotIds } from '../src/robots/models.ts'
import { stepPose } from '../src/scene/motion.ts'
import { FrameWatch, budget, guessQuality, lower, smaller } from '../src/state/quality.ts'
import { STAND_HEIGHT, useStudio } from '../src/state/store.ts'

describe('store', () => {
  beforeEach(() => {
    useStudio.setState({ robotId: 'iiwa14', lockAngle: false, gripper: false })
    useStudio.getState().resetPose()
  })
  const s = () => useStudio.getState()

  it('keeps the slider, the tool position and the arm in agreement', () => {
    s().setJoint(0, 0.5)
    expect(s().goal[0]).toBe(0.5)
    expect(distance(s().target.pos, toolPose(models.iiwa14, s().goal).pos)).toBeLessThan(1e-12)
  })

  it('never lets a slider pass a joint limit', () => {
    s().setJoint(1, 99)
    expect(s().goal[1]).toBe(models.iiwa14.joints[1].max)
  })

  it('reports an unreachable target and recovers from it', () => {
    s().moveTool([3, 0, 0.3])
    expect(s().status).toBe('out-of-reach')
    s().recall()
    expect(s().status).toBe('ok')
    expect(distance(s().target.pos, toolPose(models.iiwa14, s().goal).pos)).toBeLessThan(1e-12)
  })

  it('does not move the arm when the angle is locked and must change', () => {
    s().setLockAngle(true)
    const before = s().goal
    s().moveTool([0.9, 0, 0.36])
    expect(s().status).toBe('angle-locked')
    expect(s().goal).toEqual(before)
    s().setLockAngle(false)
    expect(s().status).toBe('tilted')
  })

  it('does not accept a target below the floor', () => {
    s().moveTool([0.5, 0, -4])
    expect(s().target.pos[2]).toBe(-STAND_HEIGHT)
  })

  it('moves the tool point to the fingers when the gripper goes on, without moving the arm', () => {
    const before = s().goal
    const flange = s().target.pos
    s().setGripper(true)
    expect(s().goal).toEqual(before)
    // The point between the fingers sits 0.156 m in front of the flange.
    expect(distance(s().target.pos, flange)).toBeCloseTo(0.1558, 3)
    s().setGripper(false)
    expect(distance(s().target.pos, flange)).toBeLessThan(1e-12)
  })

  it('points the tool straight down on request', () => {
    s().setJoint(5, 0.4)
    s().pointDown()
    const down = rotate(toolPose(models.iiwa14, s().goal).quat, [0, 0, 1])
    expect(down[2]).toBeLessThan(-0.99999)
  })
})

describe('motion', () => {
  it('arrives at the goal without overshooting', () => {
    const q = [0, 0]
    let frames = 0
    while (stepPose(q, [1, -0.5], 1 / 60)) {
      expect(q[0]).toBeLessThanOrEqual(1)
      expect(q[1]).toBeGreaterThanOrEqual(-0.5)
      if (++frames > 200) throw new Error('never arrives')
    }
    expect(q).toEqual([1, -0.5])
  })
})

describe('automatic quality', () => {
  it('drops when frames are slow and holds when they are fast', () => {
    const run = (ms: number) => {
      const w = new FrameWatch(24, 40)
      return Array.from({ length: 40 }, () => w.push(ms)).at(-1)
    }
    expect(run(16.7)).toBe(false)
    expect(run(40)).toBe(true)
  })
  it('forgives a few hiccups', () => {
    const w = new FrameWatch(24, 40)
    expect(Array.from({ length: 40 }, (_, i) => w.push(i % 13 === 0 ? 300 : 16)).at(-1)).toBe(false)
  })
  it('gets lighter below 50 frames per second on a computer and 30 on a phone, and not above', () => {
    const slow = (fps: number, touch: boolean) => {
      const w = new FrameWatch(budget(touch), 40)
      return Array.from({ length: 40 }, () => w.push(1000 / fps)).at(-1)
    }
    expect([slow(60, false), slow(48, false), slow(35, true), slow(29, true)]).toEqual([false, true, false, true])
    expect([smaller(1), smaller(0.8), smaller(0.65)]).toEqual([0.8, 0.65, 0.65])
  })
  it('starts low without a graphics card and stops at the lowest level', () => {
    expect(guessQuality({ renderer: 'Google SwiftShader', cores: 16, touch: false })).toBe('low')
    expect(guessQuality({ renderer: 'NVIDIA GeForce RTX 4060', cores: 12, touch: false })).toBe('high')
    expect(guessQuality({ renderer: 'Apple GPU', cores: 6, touch: true })).toBe('low')
    expect(lower('low')).toBe('low')
  })
})

describe('credits', () => {
  it.each(['gripper2f85', 'mir250'] as const)('%s ships its license text', (id) => {
    expect(readFileSync(`public${extras[id].license.text}`, 'utf8').length).toBeGreaterThan(1000)
  })
  it.each(robotIds)('%s ships its license text, thumbnail and joint names', (id) => {
    const entry = catalog[id]
    expect(readFileSync(`public${entry.license.text}`, 'utf8').length).toBeGreaterThan(1000)
    expect(existsSync(`public/thumbs/${id}.webp`)).toBe(true)
    expect(entry.joints.length).toBe(models[id].joints.length)
    expect(entry.parts.length).toBe(models[id].joints.length)
    for (const spec of Object.values(entry.specs)) if (spec) expect(spec.source).toMatch(/^https:\/\//)
  })
})
