/** Comparing two arms: the same numbers as in the app, and margins that can be checked by hand. */
import { describe, expect, it } from 'vitest'
import { compareSide, reachMargin } from '../src/cell/compare.ts'
import { partsOf, withArm } from '../src/cell/sides.ts'
import { examples } from '../src/cell/examples.ts'
import { toolPose } from '../src/kinematics/fk.ts'
import { solvePostures } from '../src/kinematics/ik.ts'
import { armModel, models } from '../src/robots/models.ts'
import { catalog, gripperSpecs } from '../src/robots/catalog.ts'
import { planTask } from '../src/cell/shift.ts'
import { planInputOf } from '../src/cell/stored.ts'

const pallet = examples.find((e) => e.id === 'pallet')!.cell
const heavy = examples.find((e) => e.id === 'heavy-part')!.cell

describe('comparing arms', () => {
  it('gives the times of the app itself, for the arm in the cell', () => {
    const side = compareSide({ cell: pallet, robot: pallet.robot.model, job: 'task' })
    const own = planTask(planInputOf(pallet)!)
    expect(own.ok && side.plan!.seconds).toBe(own.ok && own.plan.seconds)
    expect(side.cycle! * pallet.job!.moves.length).toBeCloseTo(side.plan!.seconds, 9)
    expect(side.perHour! * side.cycle!).toBeCloseTo(3600, 6)
  })

  it('counts payload as the maker does: part and gripper together', () => {
    const side = compareSide({ cell: pallet, robot: 'irb1200', job: 'task' })
    const part = Math.max(...pallet.items.filter((i) => pallet.job!.moves.some((m) => m.part === i.id)).map((i) => i.weight!))
    expect(side.load).toBeCloseTo(part + gripperSpecs.weight.value, 9)
    expect(side.payload).toBe(catalog.irb1200.specs.payload!.value)
  })

  it('says why an arm cannot do the job, and changes nothing else in the cell', () => {
    const [part, to] = [heavy.items.find((i) => i.kind === 'box')!, heavy.items.find((i) => i.kind === 'pallet' || i.kind === 'table')!]
    const cell = { ...heavy, job: { moves: [{ part: part.id, to: to.id, x: 0, y: 0, turn: 0 }] } }
    const side = compareSide({ cell, robot: 'ur5e', job: 'task' })
    expect(side.why).toMatch(/heavy/i)
    expect(side.cycle).toBe(null)
    expect(partsOf(cell, 'task')[0]).toBe(part)
    expect(withArm(cell, 'iiwa14').items).toBe(cell.items)
    expect(withArm(cell, 'iiwa14').robot).toMatchObject({ model: 'iiwa14', x: cell.robot.x, joints: models.iiwa14.ready })
  })

  it('measures the reach that is left with the real joints', () => {
    // One place, 0.5 m in front of the arm, gripper down. Then the farthest one is looked for in another way.
    const model = armModel('ur10e', true)
    const quat = [1, 0, 0, 0] as [number, number, number, number]
    const [q] = solvePostures(model, model.ready, { pos: [0.5, 0, 0.2], quat }, 40)
    expect(toolPose(model, q).pos[0]).toBeCloseTo(0.5, 3)
    const track = { q: [q], u: [0], m: [q], seconds: 1, ramp: 0.5 }
    const steps = [{ move: 0, kind: 'approach' as const, start: 0, seconds: 1, path: [], legs: [{ seconds: 1, track, grip: [0, 0] as [number, number] }] }]
    const margin = reachMargin('ur10e', true, [{ steps }])!
    expect(margin % 10).toBe(0)
    const can = (x: number) => solvePostures(model, model.ready, { pos: [x, 0, 0.2], quat }, 40).length > 0
    expect(can(0.5 + margin / 1000 - 0.005)).toBe(true)
    expect(can(0.5 + margin / 1000 + 0.03)).toBe(false)
  })
})
