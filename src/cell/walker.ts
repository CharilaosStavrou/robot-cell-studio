/**
 * What the humanoid does in a plan, next to the arm. Only the bookkeeping is here. How its body
 * moves is worked out by the engine, which is loaded the first time a cell has a humanoid.
 */
import type { BodyPose } from '../humanoid/body.ts'
import type { HumanoidPlan, Moment, Stage } from '../humanoid/plan.ts'
import { quatFromAxisAngle, toDeg, toRad } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { Item } from './items.ts'
import { wrapTurn } from './items.ts'
import type { Frame, Plan } from './planner.ts'

/** One job of the humanoid. It stands still in between. */
export interface WalkerJob {
  /** The move it does, or the one after which it gets out of the way. */
  move: number
  start: number
  plan: HumanoidPlan
}
export interface Walker {
  id: string
  robot: HumanoidId
  /** Walking speed in metres per second. */
  speed: number
  jobs: WalkerJob[]
  /** Seconds that each of the two stands still because of the other. */
  waits: { arm: number; walker: number }
}
/** What is seen of the humanoid at a moment. */
export interface Walking {
  id: string
  moment: Moment
  /** The job, what it is busy with, and whether it is done or has not begun. */
  job: number
  stage: Stage | null
}

/** What it is busy with, in words. */
export const stageWords: Record<Stage, { label: string; text: string; state: 'moving' | 'working' }> = {
  walk: { label: 'Walks', text: 'It walks to the box. Balance while walking is not simulated.', state: 'moving' },
  reach: { label: 'Reaches', text: 'It bends, and both palms go to the sides of the box.', state: 'working' },
  grip: { label: 'Grips', text: 'Both palms press on the box. Grip force and friction are not calculated.', state: 'working' },
  lift: { label: 'Lifts', text: 'It lifts the box and stands up. The centre of mass stays above the feet.', state: 'working' },
  carry: { label: 'Carries', text: 'It steps back and carries the box to its destination.', state: 'moving' },
  lower: { label: 'Puts down', text: 'It bends and puts the box down. The centre of mass stays above the feet.', state: 'working' },
  release: { label: 'Lets go', text: 'The palms move away from the box.', state: 'working' },
  rise: { label: 'Stands up', text: 'It stands up again, with its hands clear of the box.', state: 'working' },
  back: { label: 'Walks back', text: 'It walks back to where it waits for the next box. Balance while walking is not simulated.', state: 'moving' },
  stand: { label: 'Steps back', text: 'It steps back and lowers its arms.', state: 'moving' },
}

/** A foot on the floor, seen from above: metres, radians, and when it stands there. */
export interface Print {
  x: number
  y: number
  a: number
  from: number
  to: number
}
/** Length and width of a sole in metres, from the 3D models. */
export const SOLE: Record<HumanoidId, [number, number]> = { apollo: [0.21, 0.086], g1: [0.21, 0.076] }
/** The footsteps of one job, with the two that it begins on. */
export const stepsOf = (prints: readonly Print[], { start, plan }: WalkerJob): Print[] => prints.filter((p) => p.to > start && p.from < start + plan.seconds)
/** Every place where a foot stands during the jobs of a humanoid, and the line that its middle follows. */
export function printsOf(walker: Walker): { prints: Print[]; line: [number, number][] } {
  const [first] = walker.jobs
  const now = first.plan.first.map((f): Print => ({ ...f, from: 0, to: Infinity }))
  const prints = [...now]
  const line: [number, number][] = []
  const middle = () => line.push([(now[0].x + now[1].x) / 2, (now[0].y + now[1].y) / 2])
  middle()
  // Every job begins where the one before has ended.
  for (const { start, plan } of walker.jobs) {
    for (const s of plan.steps) {
      now[s.foot].to = start + s.start
      now[s.foot] = { ...s.to, from: start + s.start + s.seconds, to: Infinity }
      prints.push(now[s.foot])
      middle()
    }
  }
  return { prints, line }
}

export interface Engine {
  poseAt: (plan: HumanoidPlan, time: number) => Moment
  /** Standing still, seen from the spot between its feet. */
  standing: (robot: HumanoidId) => BodyPose
}
let engine: Engine | null = null
export const setEngine = (e: Engine) => {
  engine = e
}
export const theEngine = () => engine
/** Loads what is needed to move a humanoid. Nothing of it is part of the first page. */
export const loadEngine = (): Promise<void> => (engine ? Promise.resolve() : import('../humanoid/engine.ts').then((m) => setEngine(m.engine)))

export const jobAt = (walker: Walker, time: number): number => Math.max(0, walker.jobs.findLastIndex((j) => j.start <= time + 1e-9))
export function stageAt(walker: Walker, time: number): Stage | null {
  const job = walker.jobs[jobAt(walker, time)]
  const t = time - job.start
  return t < 0 || t > job.plan.seconds ? null : (job.plan.stages.findLast((s) => s.start <= t + 1e-9)?.kind ?? null)
}
const stageOf = (plan: HumanoidPlan, kind: Stage) => plan.stages.find((s) => s.kind === kind)!
/** When a job takes its box off, and when it stands at its new place. */
export const takes = ({ start, plan }: WalkerJob): [taken: number, put: number] => (plan.box ? [start + stageOf(plan, 'lift').start, start + stageOf(plan, 'release').start] : [Infinity, Infinity])

/** Adds the humanoid, and the boxes it moves, to a moment of the arm. */
export function withWalker(plan: Plan, frame: Frame, time: number): Frame {
  const walker = plan.walker!
  if (!engine) return frame
  const at = jobAt(walker, time)
  const job = walker.jobs[at]
  const moment = engine.poseAt(job.plan, Math.min(job.plan.seconds, Math.max(0, time - job.start)))
  const shown = new Map<string, Item>()
  let carried: Frame['held'] = null
  for (const id of new Set(walker.jobs.flatMap((j) => j.plan.box?.id ?? []))) {
    // Whoever took it last before now decides where it is.
    let last: { at: number; job: WalkerJob | null } = { at: -1, job: null }
    let mine = false
    for (const j of walker.jobs) {
      if (j.plan.box?.id !== id) continue
      const [taken] = takes(j)
      if (taken <= time && taken > last.at) [last, mine] = [{ at: taken, job: j }, true]
    }
    plan.steps.forEach((s) => {
      if (s.kind === 'lift' && plan.loads[s.move]?.id === id && s.start <= time && s.start > last.at) [last, mine] = [{ at: s.start, job: null }, false]
    })
    if (last.at < 0) shown.set(id, plan.worlds[0].find((i) => i.id === id)!)
    else if (mine) {
      const put = takes(last.job!)[1]
      if (time >= put || !moment.box) shown.set(id, time >= put ? last.job!.plan.goal! : last.job!.plan.box!)
      else carried = { id, ...moment.box }
    }
  }
  const { pos, quat } = moment.root
  const turn = wrapTurn(toDeg(Math.atan2(2 * (quat[3] * quat[2] + quat[0] * quat[1]), 1 - 2 * (quat[1] ** 2 + quat[2] ** 2))))
  return {
    ...frame,
    items: frame.items.map((i) => (i.id === walker.id ? { ...i, x: pos[0], y: pos[1], turn } : (shown.get(i.id) ?? i))),
    carried,
    walker: { id: walker.id, moment, job: at, stage: stageAt(walker, time) },
  }
}

/** How a box stands that is not held. */
export const restPose = (i: Item): { pos: Vec3; quat: Quat } => ({ pos: [i.x, i.y, i.z], quat: quatFromAxisAngle([0, 0, 1], toRad(i.turn)) })
