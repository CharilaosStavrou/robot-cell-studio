/** A change of posture: the arm stops, checks the whole way, and moves at a real joint speed. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))

import { armHits } from '../src/cell/check.ts'
import { kinds } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import { SPEED, legSeconds, pathHits, planSwing, swingAt, swingSeconds } from '../src/cell/swing.ts'
import { toolPose } from '../src/kinematics/fk.ts'
import { distance, toDeg, toRad } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { catalog } from '../src/robots/catalog.ts'
import { armModel, models, robotIds } from '../src/robots/models.ts'
import type { RobotId } from '../src/robots/models.ts'
import { useCell } from '../src/state/cell.ts'
import { useStudio } from '../src/state/store.ts'
import { advanceSwing, startSwing, stopSwing } from '../src/state/swing.ts'

const home = { x: 0, y: 0, turn: 0 }
const s = () => useStudio.getState()
const FRAME = 1 / 60
const largest = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
const free = (h: ReturnType<typeof armHits>) => !h.self.length && !h.floor.length && !h.stand.length && !h.items.length
const parts = (h: ReturnType<typeof armHits>) => [...h.self.map((p) => p.join()), ...h.floor.map((l) => `floor ${l}`), ...h.stand.map((l) => `stand ${l}`)]
const state = (model: RobotId, joints: number[]) => ({ model, gripper: true, closed: false, joints })
const wall = (x: number, y: number, turn = 0): Item => ({ id: 'fence-1', kind: 'fence', x, y, z: 0, turn, size: [1.2, 0.05, 2.4] })

beforeEach(async () => {
  await s().selectRobot('ur5e')
  s().setGripper(true)
  s().set({ dragging: false })
  useCell.setState({ items: [], place: home })
})

describe('speed', () => {
  it.each(robotIds)('%s never turns a joint faster than half its datasheet speed', (id) => {
    const { joints, ready } = models[id]
    const to = ready.map((q, i) => (q > 0 ? joints[i].min : joints[i].max) * 0.6)
    const swing = { via: [ready, to, ready], seconds: [legSeconds(id, ready, to), legSeconds(id, to, ready)] }
    const limit = catalog[id].speeds.value.map((v) => toRad(v) * SPEED)
    let top = 0
    for (let t = 0; t < swingSeconds(swing); t += FRAME / 4) {
      const [a, b] = [swingAt(swing, t), swingAt(swing, t + FRAME / 4)]
      top = Math.max(top, ...a.map((v, i) => Math.abs(b[i] - v) / (FRAME / 4) / limit[i]))
    }
    expect(top).toBeLessThanOrEqual(1.0001)
    expect(top).toBeGreaterThan(0.99) // and it does use the speed it may
    expect(swingAt(swing, 1e9)).toEqual(ready)
  })
})

describe('the way there', () => {
  const from = models.ur5e.ready
  const to = from.map((q, i) => (i === 0 ? q + Math.PI : q))

  it('is checked in between, not only at its end', () => {
    // The arm turns half round. A fence stands halfway; both ends are free of it.
    const fence = wall(0, 0.95, 90)
    expect(free(armHits(state('ur5e', from), home, [fence]))).toBe(true)
    expect(free(armHits(state('ur5e', to), home, [fence]))).toBe(true)
    expect(pathHits(state('ur5e', from), to, home, [])).toBeNull()
    expect(pathHits(state('ur5e', from), to, home, [fence])!.items[0].id).toBe('fence-1')
  })

  it('takes the next posture when the way to the closest one is not free', () => {
    const other = from.map((q, i) => (i === 0 ? q - Math.PI : q)) // the same pose, the other way round
    const plan = planSwing(state('ur5e', from), [to, other], home, [wall(0, 0.95, 90)])
    expect(plan.ok && plan.swing.via.at(-1)).toEqual(other)
  })

  it('gives up, and says why, when every way is blocked', () => {
    const plan = planSwing(state('ur5e', from), [to], home, [wall(0, 0.95, 90)])
    expect(!plan.ok && plan.hits.items[0].id).toBe('fence-1')
  })

  it('lets an arm that already touches something get out', () => {
    const { pos } = toolPose(armModel('ur5e', true), from)
    const box: Item = { id: 'box-1', kind: 'box', x: pos[0], y: pos[1], z: pos[2] + 0.5 - 0.06, turn: 0, size: [...kinds.box.size] }
    expect(free(armHits(state('ur5e', from), home, [box]))).toBe(false)
    expect(pathHits(state('ur5e', from), to, home, [box])).toBeNull()
  })

  it('never ends in a collision, not even one that was there before', () => {
    const near = from.map((q, i) => (i === 0 ? q + 0.02 : q))
    const { pos } = toolPose(armModel('ur5e', true), from)
    const box: Item = { id: 'box-1', kind: 'box', x: pos[0], y: pos[1], z: pos[2] + 0.5 - 0.06, turn: 0, size: [...kinds.box.size] }
    expect(pathHits(state('ur5e', from), near, home, [box])!.items[0].id).toBe('box-1')
  })
})

const table: string[] = []
afterAll(() => console.log(['Long drags of 1.1 m out and back, through the app:', ...table].join('\n')))

/** The six paths of drag.test.ts, this time with everything that happens in the app. */
const PATHS: Record<string, Vec3> = {
  outward: [1, 0, 0],
  up: [0, 0, 1],
  sideways: [0, 1, 0],
  'through the base': [-1, 0, 0],
  down: [0.2, 0, -1],
  'across the back': [-0.6, 0.7, 0.4],
}
const STEPS = 120

describe.each(robotIds)('%s on long drags', (id) => {
  it.each(Object.keys(PATHS))('never jumps while dragged %s', async (name) => {
    await s().selectRobot(id)
    s().setGripper(false)
    const start = s().target
    const speeds = catalog[id].speeds.value.map((v) => toRad(v) * SPEED)
    let kept = 0
    const swings: string[] = []
    let blocked = 0
    let slowest = 0
    s().set({ dragging: true })
    for (let i = 0; i <= 2 * STEPS; i++) {
      const k = ((i <= STEPS ? i : 2 * STEPS - i) / STEPS) * 1.1
      const before = s().goal
      const pos = start.pos.map((v, a) => v + PATHS[name][a] * k) as Vec3
      const behind = distance(toolPose(models[id], before).pos, pos)
      let t = performance.now()
      s().moveTool(pos, start.quat)
      slowest = Math.max(slowest, performance.now() - t)
      if (!s().change) {
        const jump = largest(s().goal, before)
        // Coming back after a stop, the tool has more than one step to catch up on.
        if (behind < 0.02) kept = Math.max(kept, jump)
        expect(jump).toBeLessThanOrEqual(0.4 * Math.max(1, Math.ceil(behind / 0.02)))
        continue
      }
      // Stopped, and waiting for the user to let go.
      expect(s().goal).toEqual(before)
      expect(s().change!.phase).toBe('waiting')
      s().set({ dragging: false })
      t = performance.now()
      startSwing()
      slowest = Math.max(slowest, performance.now() - t)
      if (s().change!.phase === 'blocked') {
        blocked++
        expect(s().goal).toEqual(before)
      } else {
        let seconds = 0
        let touching = parts(armHits({ ...state(id, before), gripper: false }, home, []))
        let more = true
        while (more) {
          const last = s().goal
          more = advanceSwing(FRAME)
          seconds += FRAME
          s().goal.forEach((q, j) => expect(Math.abs(q - last[j])).toBeLessThanOrEqual(speeds[j] * FRAME * 1.0001))
          // The user may have pushed the arm into itself before. It may leave that, not add to it.
          const now = parts(armHits({ ...state(id, s().goal), gripper: false }, home, []))
          expect(now.filter((k) => !touching.includes(k))).toEqual([])
          touching = now
        }
        expect(s().change).toBeNull()
        expect(touching).toEqual([])
        expect(distance(toolPose(models[id], s().goal).pos, s().target.pos)).toBeLessThan(5e-4)
        swings.push(`${toDeg(largest(s().goal, before)).toFixed(0)} deg in ${seconds.toFixed(1)} s`)
      }
      s().set({ dragging: true })
    }
    s().set({ dragging: false })
    table.push(
      `${id.padEnd(8)} ${name.padEnd(17)} largest step ${toDeg(kept).toFixed(0).padStart(3)} deg` +
        (swings.length ? `, posture moved ${swings.join(', ')}` : '') +
        (blocked ? `, refused at ${blocked} positions` : '') + `   [${slowest.toFixed(0)} ms]`,
    )
  })
})

describe('while it moves', () => {
  /** Asks the iiwa for a point that only another posture reaches. */
  async function begin() {
    await s().selectRobot('ur5e')
    const goal = s().goal
    const other = goal.map((q, i) => (i === 0 ? q + 1.5 : q))
    useStudio.setState({ change: { phase: 'waiting', options: [other], then: { status: 'ok', tilt: 0 } } })
    startSwing()
    for (let i = 0; i < 30; i++) advanceSwing(FRAME)
    return { goal, other }
  }

  it('stops where it is when asked', async () => {
    const { goal, other } = await begin()
    const here = s().goal
    expect(here[0]).toBeGreaterThan(goal[0])
    expect(here[0]).toBeLessThan(other[0])
    stopSwing()
    expect(advanceSwing(FRAME)).toBe(false)
    expect(s().goal).toEqual(here)
    expect(s().change).toBeNull()
    expect(distance(s().target.pos, toolPose(armModel('ur5e', true), here).pos)).toBeLessThan(1e-9)
  })

  it('looks again when something is put in its way', async () => {
    await begin()
    const here = s().goal
    const { pos } = toolPose(armModel('ur5e', true), swingAt({ via: [here, here.map((q, i) => (i ? q : q + 0.6))], seconds: [1] }, 1))
    const a = Math.atan2(pos[1], pos[0])
    useCell.setState({ items: [wall(0.6 * Math.cos(a), 0.6 * Math.sin(a), toDeg(a))] })
    expect(advanceSwing(FRAME)).toBe(false)
    const { change } = s()
    expect(change?.phase).toBe('blocked')
    expect(change?.phase === 'blocked' && change.why).toMatch(/runs into Fence 1$/)
    expect(s().goal).toEqual(here)
  })

  it('gives way to the user', async () => {
    await begin()
    s().setJoint(3, 0.2)
    expect(s().change).toBeNull()
  })
})
