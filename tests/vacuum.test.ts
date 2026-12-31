/** The generic vacuum gripper: numbers, load, plans that are played again in small steps, files. */
import { describe, expect, it } from 'vitest'
import { STAND_HEIGHT } from '../src/cell/check.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { gripHeight, reachPart } from '../src/cell/fit.ts'
import { blocks, kinds, toCell } from '../src/cell/items.ts'
import type { Item } from '../src/cell/items.ts'
import type { Line } from '../src/cell/line.ts'
import { checkPart } from '../src/cell/load.ts'
import { frameAt } from '../src/cell/planner.ts'
import type { Frame } from '../src/cell/planner.ts'
import { planTask } from '../src/cell/shift.ts'
import { findFixes } from '../src/cell/fixes.ts'
import { keyOf, planInputOf } from '../src/cell/stored.ts'
import { solid, solidsTouch } from '../src/collision/arm.ts'
import type { Solid } from '../src/collision/arm.ts'
import { linkPoses, toolPoseFrom } from '../src/kinematics/fk.ts'
import { measureReach } from '../src/kinematics/ik.ts'
import { add, distance, rotate, toRad } from '../src/kinematics/math.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { vacuumSpecs } from '../src/robots/catalog.ts'
import { armModel, models, robotIds } from '../src/robots/models.ts'
import type { RobotId } from '../src/robots/models.ts'
import { audit, good, input, move, place, table } from './task.ts'
import { auditLine, goodLine, runOf } from './line.ts'

const carton = (n: number, x: number, y: number, z: number, weight = 3, size: Item['size'] = [0.4, 0.3, 0.25]): Item => ({ id: `box-${n}`, kind: 'box', x, y, z, turn: 0, size, weight, make: 'carton' })
const hand = 'vacuum' as const
const problems = (weight: number, size: Item['size'], robot: RobotId = 'ur10e') => checkPart({ weight, size }, robot, true, hand).problems.map((p) => p.what)

describe('the numbers', () => {
  it('are those of the VG10 data sheet of OnRobot', () => {
    const { weight, payload, grip, release, size } = vacuumSpecs
    expect([weight, payload, grip, release].map((s) => `${s.value} ${s.unit}`)).toEqual(['1.62 kg', '10 kg', '0.35 s', '0.2 s'])
    expect(size.value).toEqual([390, 390, 105])
    for (const s of [weight, payload, grip, release, size]) expect(s.source).toBe('https://onrobot.com/storage/datasheets/vg10.pdf')
  })
  it('give the reach of every arm with it, as it is measured for the other gripper', () => {
    for (const id of robotIds) {
      const model = armModel(id, true, hand)
      const flange = models[id].tool
      expect(distance(model.tool.pos, flange.pos), id).toBeCloseTo(0.105, 9)
      expect(model.reach.radius, id).toBeCloseTo(measureReach({ ...model, reach: { ...model.reach, radius: 9 } }, model.reach.center), 3)
    }
  })
})

describe('the load', () => {
  it('counts 1.62 kg for the gripper', () => {
    expect(checkPart({ weight: 3, size: [0.4, 0.3, 0.25] }, 'ur10e', true, hand).load).toBeCloseTo(4.62, 9)
    // 5 - 1.62 = 3.38 kg are left on an UR5e.
    expect(problems(3.38, [0.4, 0.3, 0.25], 'ur5e')).toEqual([])
    expect(problems(3.39, [0.4, 0.3, 0.25], 'ur5e')).toEqual(['arm'])
  })
  it('holds a carton that the 2F-85 cannot, up to 10 kg', () => {
    expect(checkPart({ weight: 3, size: [0.4, 0.3, 0.25] }, 'ur10e').problems.map((p) => p.what)).toEqual(['grip-width'])
    expect(problems(10, [0.4, 0.3, 0.25])).toEqual([])
    expect(problems(10.01, [0.4, 0.3, 0.25], 'iiwa14')).toEqual(['grip-weight'])
  })
  it('needs a top that is large enough for its cups', () => {
    expect(problems(1, [0.08, 0.08, 0.1])).toEqual([])
    expect(problems(1, [0.3, 0.079, 0.1])).toEqual(['grip-width'])
  })
  it('takes a part at its top', () => {
    expect(gripHeight({ size: [0.4, 0.3, 0.25] }, hand)).toBe(0.25)
  })
})

/** The gripper and what it holds as plain boxes in the cell, put together here from the data sheet and not by the app. */
function seen(robot: RobotId, f: Frame): { gripper: Solid; load: Solid | null } {
  const flange = toolPoseFrom(models[robot], linkPoses(models[robot], f.joints))
  const inCell = (p: Vec3): Vec3 => {
    const [x, y, z] = add(flange.pos, rotate(flange.quat, p))
    return [...toCell(place, x, y), z + STAND_HEIGHT]
  }
  const box = (half: number, from: number, to: number) => solid([from, to].flatMap((z) => [-half, half].flatMap((x) => [-half, half].map((y) => inCell([x, y, z])))))
  const item = f.held && f.items.find((i) => i.id === f.held!.id)!
  return {
    gripper: box(0.195 - 0.001, 0.036, 0.1),
    load: item && solid([0.002, item.size[2] - 0.002].flatMap((z) => [-1, 1].flatMap((a) => [-1, 1].map((b) => add(f.held!.pos, rotate(f.held!.quat, [a * (item.size[0] / 2 - 0.002), b * (item.size[1] / 2 - 0.002), z])))))),
  }
}
const solidsOf = (i: Item) => blocks(i).map(({ at, half }) => solid([-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c): Vec3 => [...toCell(i, at[0] + a * half[0], at[1] + b * half[1]), i.z + at[2] + c * half[2]])))))

const cell = (robot: RobotId) => {
  const near = robot === 'ur10e' ? 0.75 : 0.68
  return [table(1, 0.1, -near), table(2, 0.1, near), carton(1, 0.1, -near + 0.08, 0.6, robot === 'panda' ? 1.3 : 3, [0.3, 0.2, 0.2])]
}

describe('a task with it', () => {
  it.each(robotIds)('%s: plans, keeps to its limits and touches nothing', (robot) => {
    const plan = good(input(robot, cell(robot), [move(1, 'table-2', 0.05, -0.1)], { hand }))
    expect(plan.hand).toBe('vacuum')
    const played = audit(plan)
    expect(played.collisions).toEqual([])
    expect(played.speed).toBeLessThanOrEqual(0.5 + 1e-3)
    // Once more in steps of 10 ms with boxes that this test puts together itself.
    let least = Infinity
    for (let t = 0; t <= plan.seconds; t += 0.01) {
      const f = frameAt(plan, t)
      const mine = seen(robot, f)
      const { kind, move: n } = plan.steps[f.step]
      const others = f.items.filter((i) => i.id !== f.held?.id)
      for (const i of others) {
        for (const s of solidsOf(i)) {
          expect(solidsTouch(mine.gripper, s), `gripper and ${i.id} at ${t.toFixed(2)} s, ${kind}`).toBe(false)
          const base = kind === 'lift' || kind === 'place'
          if (mine.load && !base) expect(solidsTouch(mine.load, s), `part and ${i.id} at ${t.toFixed(2)} s, ${kind}`).toBe(false)
        }
      }
      if (mine.load) least = Math.min(least, distance(mine.load.center, [mine.gripper.center[0], mine.gripper.center[1], mine.load.center[2]]))
      void n
    }
    // It hangs under the middle of the gripper, so nothing sticks out more on one side.
    expect(least).toBeLessThan(0.002)
    console.log(`${robot}: ${plan.seconds.toFixed(1)} s`)
  })

  it('takes 0.35 s to grip and 0.20 s to let go, from the top of the part', () => {
    const plan = good(input('ur10e', cell('ur10e'), [move(1, 'table-2')], { hand }))
    const of = (kind: string) => plan.steps.find((s) => s.kind === kind)!
    expect(of('grip').seconds).toBeCloseTo(0.35, 9)
    expect(of('release').seconds).toBeCloseTo(0.2, 9)
    const f = frameAt(plan, of('grip').start + 0.1)
    const flange = toolPoseFrom(models.ur10e, linkPoses(models.ur10e, f.joints))
    expect(flange.pos[2] + STAND_HEIGHT).toBeCloseTo(0.6 + 0.2 + 0.105, 3)
    // And it looks straight down.
    expect(rotate(flange.quat, [0, 0, 1])[2]).toBeCloseTo(-1, 4)
  })

  it('is wide, and does not go where only the 2F-85 fits', () => {
    // Two posts, 300 mm apart, stand higher than the part between them.
    const part = carton(1, 0.1, -0.6, 0.6, 1, [0.08, 0.08, 0.1])
    const posts = [-0.15, 0.15].map((x, i): Item => ({ id: `box-${i + 8}`, kind: 'box', x: 0.1 + x, y: -0.6, z: 0.6, turn: 0, size: [0.04, 0.04, 0.16], weight: 1 }))
    const items = [table(1, 0.1, -0.68), table(2, 0.1, 0.68), part, ...posts]
    const narrow = planTask(input('ur10e', items, [move(1, 'table-2')]))
    expect(narrow.ok).toBe(true)
    const wide = planTask(input('ur10e', items, [move(1, 'table-2')], { hand }))
    expect(wide).toMatchObject({ ok: false, cause: 'way' })
    if (!wide.ok) expect(wide.why).toMatch(/the gripper runs into Box [89]/)
  })
  it('puts cartons side by side on a pallet', () => {
    const pallet: Item = { id: 'pallet-1', kind: 'pallet', x: 0.2, y: 0.8, z: 0, turn: 0, size: [...kinds.pallet.size] }
    const items = [table(1, 0.1, -0.8), pallet, carton(1, -0.15, -0.72, 0.6), carton(2, 0.35, -0.72, 0.6)]
    const plan = good(input('ur10e', items, [move(1, 'pallet-1', 0.205, -0.1), move(2, 'pallet-1', -0.205, -0.1)], { hand }))
    expect(audit(plan).collisions).toEqual([])
    const [a, b] = ['box-1', 'box-2'].map((id) => plan.worlds[2].find((i) => i.id === id)!)
    expect([a.x - b.x, a.y - b.y, a.z]).toEqual([expect.closeTo(0.41, 6), expect.closeTo(0, 6), 0.144])
  })
  it('reaches less high things only when there is room above them', () => {
    expect(reachPart('ur10e', carton(1, 0, -0.7, 0.6), place, [], hand).ok).toBe(true)
    expect(reachPart('ur10e', carton(1, 0, -2.4, 0.6), place, [], hand)).toMatchObject({ ok: false })
  })
  it('is offered when the part is too wide for the 2F-85, after the whole task was planned with it', () => {
    const task = input('ur10e', cell('ur10e'), [move(1, 'table-2', 0.05, -0.1)])
    const no = planTask(task)
    expect(no).toMatchObject({ ok: false, cause: 'load' })
    if (no.ok) return
    const fix = findFixes(task, no).find((f) => f.kind === 'hand')
    expect(fix).toMatchObject({ kind: 'hand', button: 'Use the vacuum gripper' })
  })
})

describe('production with it', () => {
  const line: Line = {
    from: 'conveyor-1', machine: null, to: 'pallet-1', part: { make: 'carton', size: [0.4, 0.3, 0.25], weight: 3 },
    belt: { speed: 0.2, interval: 8 }, machining: 45, pace: 0.5, stack: { columns: 2, rows: 2, layers: 2 }, change: 60,
    trip: { count: 4, away: 60 }, battery: { start: 1, low: 0.2, full: 0.9 }, hours: 8,
  }
  const items: Item[] = [
    { id: 'conveyor-1', kind: 'conveyor', x: 1.1, y: 0.85, z: 0, turn: 180, size: [2.8, 0.5, 0.75] },
    { id: 'pallet-1', kind: 'pallet', x: -0.95, y: -0.1, z: 0, turn: -90, size: [...kinds.pallet.size] },
  ]
  it('stacks cartons from a conveyor onto a pallet, and touches nothing while it plays', () => {
    const task = { robot: 'ur10e' as const, gripper: true, hand, joints: models.ur10e.ready.slice(), place: { x: 0, y: 0, turn: 180 }, items, line }
    const kit = goodLine(task)
    expect(Object.keys(kit.acts)).toHaveLength(8)
    const { cycle } = { cycle: Object.values(kit.acts).reduce((s, a) => s + a.seconds, 0) / 8 }
    const played = auditLine(task, kit, runOf(kit, 400), 0, 220, 0.1)
    expect(played.carried).toBeGreaterThan(300)
    console.log(`cartons with the vacuum gripper: ${cycle.toFixed(1)} s for one`)
  })
})

describe('files', () => {
  const base: Cell = { name: 'Vacuum', robot: { model: 'ur10e', gripper: true, hand, closed: false, joints: models.ur10e.ready.slice(), x: 0, y: 0, turn: 0 }, items: cell('ur10e'), task: null, job: { moves: [move(1, 'table-2')] } }
  it('keep it', () => {
    const back = readCell(writeCell(base))
    expect(back.ok && back.cell).toEqual(base)
  })
  it('without a word about it have the 2F-85, and the same fingerprint as before', () => {
    const { hand: _, ...robot } = base.robot
    const old = { ...base, robot }
    const back = readCell(writeCell(old))
    expect(back.ok && 'hand' in back.cell.robot).toBe(false)
    expect(keyOf(planInputOf(old)!)).not.toBe(keyOf(planInputOf(base)!))
    expect(Object.keys(planInputOf(old)!)).not.toContain('hand')
  })
  it.each([['claw'], [7], [null], [{}], ['fingers']])('refuse the gripper %j with a clear message', (wrong) => {
    const data = JSON.parse(writeCell(base))
    data.robot.hand = wrong
    const back = readCell(JSON.stringify(data))
    expect(!back.ok && back.message).toMatch(/gripper this app does not have/)
  })
  it('know no closed fingers with it', () => {
    const data = JSON.parse(writeCell(base))
    data.robot.closed = true
    const back = readCell(JSON.stringify(data))
    expect(back.ok && back.cell.robot.closed).toBe(false)
  })
})
void toRad
