/**
 * Plays plans of the humanoids in small steps and measures everything again, apart from
 * the planner: feet, floor, joints, speeds, collisions, balance and where the box ends up. Only
 * the forward kinematics and the masses are shared, and those are checked against MuJoCo.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { itemSolids } from '../src/cell/check.ts'
import type { Item } from '../src/cell/items.ts'
import { anyTouch, solid } from '../src/collision/arm.ts'
import type { Solid } from '../src/collision/arm.ts'
import { bodyMass, bodyPoses, frameOf } from '../src/humanoid/body.ts'
import { bodySpots, feetAt, footsteps } from '../src/humanoid/gait.ts'
import { hanging, manners, poseAt, standing } from '../src/humanoid/plan.ts'
import type { HumanoidPlan, Moment } from '../src/humanoid/plan.ts'
import { planCarry } from '../src/humanoid/task.ts'
import { add, distance, quatConj, rotate, rotationError, norm, sub } from '../src/kinematics/math.ts'
import type { Pose } from '../src/kinematics/fk.ts'
import type { Vec3 } from '../src/kinematics/math.ts'
import { humanoidSpecs } from '../src/robots/humanoidCatalog.ts'
import { humanoids } from '../src/robots/humanoids.ts'
import { jobs } from './humanoid-jobs.ts'

const STEP = 0.005
const mm = (v: number) => `${(v * 1000).toFixed(2)} mm`

interface Played {
  time: number
  m: Moment
  links: Pose[]
}
const play = (p: HumanoidPlan, step = STEP): Played[] =>
  Array.from({ length: Math.floor(p.seconds / step) + 1 }, (_, i) => {
    const m = poseAt(p, i * step)
    return { time: i * step, m, links: bodyPoses(humanoids[p.robot], m) }
  })

/** Follows both feet: how far one moves while it is on the floor, and how deep the lowest point gets. */
function followFeet(p: HumanoidPlan, all: Played[]) {
  const model = humanoids[p.robot]
  const out = { slide: 0, sink: 0, highest: 0, contacts: 0, air: 0 }
  const landed: (Vec3[] | null)[] = [null, null]
  for (const { links } of all) {
    let down = 0
    model.soles.forEach((sole, side) => {
      const { pos, quat } = frameOf(links, sole)
      const rim = sole.outline.map(([x, y]) => add(pos, rotate(quat, [x, y, 0])))
      const low = Math.min(...rim.map((c) => c[2]))
      out.sink = Math.max(out.sink, -low)
      out.highest = Math.max(out.highest, low)
      if (low > 0.001) return void (landed[side] = null)
      down++
      if (!landed[side]) out.contacts++
      landed[side] ??= rim
      rim.forEach((c, i) => (out.slide = Math.max(out.slide, Math.hypot(c[0] - landed[side]![i][0], c[1] - landed[side]![i][1]))))
    })
    if (!down) out.air++
  }
  return out
}

/** Highest joint speed, the joint closest to its limit, and the largest step in speed. */
function followJoints(p: HumanoidPlan, all: Played[]) {
  const { joints } = humanoids[p.robot]
  const out = { past: -Infinity, speed: 0, fastest: '', jolt: 0, when: 0, joint: 0 }
  let last: number[] | null = null
  all.forEach(({ m, time }, i) => {
    m.q.forEach((v, j) => (out.past = Math.max(out.past, joints[j].min - v, v - joints[j].max)))
    if (!i) return
    const speed = m.q.map((v, j) => (v - all[i - 1].m.q[j]) / STEP)
    speed.forEach((v, j) => {
      if (Math.abs(v) > out.speed) [out.speed, out.fastest] = [Math.abs(v), joints[j].name]
      if (last && Math.abs(v - last[j]) > out.jolt) [out.jolt, out.when, out.joint] = [Math.abs(v - last[j]), time - STEP, j]
    })
    last = speed
  })
  return out
}
/** The change of speed around a moment, for a smaller step. In a smooth movement it shrinks with the step. */
const joltAt = (p: HumanoidPlan, time: number, joint: number, step: number) => {
  let most = 0
  for (let t = time - STEP; t <= time + STEP; t += step) {
    const [a, b, c] = [t - step, t, t + step].map((s) => poseAt(p, s).q[joint])
    most = Math.max(most, Math.abs(c - 2 * b + a) / step)
  }
  return most
}

describe.each(jobs)('$name', ({ input, far: length }) => {
  const model = humanoids[input.robot]
  let plan: HumanoidPlan
  const before = input.items.find((i) => i.id === input.box)!
  let after: Item
  const { size, weight } = before
  const others = input.items.filter((i) => i.id !== input.box)
  const stage = (kind: string) => plan.stages.find((s) => s.kind === kind)!
  let all: Played[]
  beforeAll(() => {
    const result = planCarry(input)
    if (!result.ok) throw new Error(result.why)
    ;({ plan } = result)
    after = plan.goal!
    all = play(plan)
  })

  it('walks there, and puts its feet down without sliding or sinking', () => {
    const f = followFeet(plan, all)
    console.log(`feet: ${f.contacts} contacts, slide at most ${mm(f.slide)}, ${mm(f.sink)} into the floor, lifted ${mm(f.highest)}`)
    expect(f.slide).toBeLessThan(0.001)
    expect(f.sink).toBeLessThan(0.0002)
    expect(f.air).toBe(0)
    expect(f.contacts).toBe(plan.steps.length + 2)
    const start = all[0].m.root.pos
    const far = Math.max(...all.filter((p) => p.time < stage('reach').start).map((p) => p.m.root.pos[0] - start[0]))
    expect(far).toBeGreaterThan(length)
  })

  it('keeps every joint inside its limits, with no jump in position or speed', () => {
    const j = followJoints(plan, all)
    const fine = joltAt(plan, j.when, j.joint, STEP / 8)
    console.log(`joints: at least ${(-j.past).toFixed(3)} rad from a limit, at most ${j.speed.toFixed(2)} rad/s (${j.fastest}), speed changes by ${j.jolt.toFixed(3)} rad/s in ${STEP * 1000} ms and ${fine.toFixed(3)} in an eighth of it`)
    // The outer finger joints of the G1 are straight in the hand pose of its maker, which is their very limit.
    expect(j.past).toBeLessThan(1e-9)
    expect(j.speed).toBeLessThan(7)
    expect(fine).toBeLessThan(j.jolt / 4)
  })

  it('walks at 0.7 m/s at most, measured over whole steps', () => {
    const { seconds } = manners[input.robot].stride
    const every = Math.round((2 * seconds) / STEP)
    let fastest = 0
    for (let i = every; i < all.length; i++) {
      const [a, b] = [all[i - every].m.root.pos, all[i].m.root.pos]
      fastest = Math.max(fastest, Math.hypot(b[0] - a[0], b[1] - a[1]) / (every * STEP))
    }
    console.log(`fastest pair of steps: ${fastest.toFixed(3)} m/s`)
    expect(fastest).toBeLessThan(0.7 + 1e-3)
    expect(fastest).toBeGreaterThan(0.5)
  })

  it('touches nothing but the box, and that only with its hands', () => {
    const things = others.map((i) => ({ id: i.id, solids: itemSolids(i) }))
    const under = (link: number, tops: number[]) => {
      for (let k = link; k >= 0; k = model.links[k].parent) if (tops.includes(k)) return true
      return false
    }
    const hands = new Set(model.links.flatMap((_, i) => (under(i, model.palms.map((p) => p.link)) ? [i] : [])))
    const feet = new Set(model.soles.map((s) => s.link))
    const cardboard = (at: Pose): Solid[] => {
      // Half a millimetre smaller than it is, so that lying on something is not touching it.
      const half = size.map((v) => v / 2 - 0.0005)
      const corners = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c): Vec3 => [a * half[0], b * half[1], size[2] / 2 + c * half[2]])))
      return [solid(corners.map((c) => add(at.pos, rotate(at.quat, c))))]
    }
    const standsAt = (i: Item) => itemSolids(i, 0.0005)
    const found = new Set<string>()
    let checked = 0
    let last: Pose[] | null = null
    for (const { links, m, time } of all) {
      // Nothing moves more than 5 mm between two looks, or all of them are taken.
      if (last && links.every((l, i) => distance(l.pos, last![i].pos) + norm(rotationError(l.quat, last![i].quat)) * 0.3 < 0.005)) continue
      last = links
      checked++
      const body = model.links.map((l, i) => l.shapes.map((s) => solid(s.map((p) => add(links[i].pos, rotate(links[i].quat, p))))))
      const box = m.box ? cardboard(m.box) : standsAt(time < stage('lift').start ? before : after)
      body.forEach((pieces, i) => {
        const name = model.links[i].name
        if (!feet.has(i) && pieces.some((s) => s.low![2] < 0)) found.add(`${name} in the floor`)
        for (const t of things) if (anyTouch(pieces, t.solids, hands.has(i) ? 0 : 0.008)) found.add(`${name} and ${t.id}`)
        // Fingers that close lie against the box. They may press in by less than a rounding error.
        if (anyTouch(pieces, box, 0)) found.add(`${name} and the box`)
      })
      for (const [a, b, pieces] of model.selfPairs) {
        const [p, q] = pieces ? [pieces.map(([i]) => body[a][i]), pieces.map(([, j]) => body[b][j])] : [body[a], body[b]]
        const hit = pieces ? p.some((s, k) => anyTouch([s], [q[k]], 0)) : anyTouch(p, q, 0)
        if (hit) found.add(`${model.links[a].name} and ${model.links[b].name}`)
      }
      if (m.box) for (const t of things) if (anyTouch(box, t.solids, 0)) found.add(`the box and ${t.id}`)
    }
    console.log(`collisions: ${checked} poses checked`)
    expect([...found]).toEqual([])
    expect(checked).toBeGreaterThan(1500)
  })

  it('keeps the common centre of mass above its feet while it stands and lifts', () => {
    let [least, at] = [Infinity, 0]
    for (const { links, m, time } of all) {
      if (time < stage('reach').start || time > stage('rise').start + stage('rise').seconds) continue
      if (time > stage('carry').start && time < stage('lower').start) continue
      const body = bodyMass(model, links)
      const load = m.box ?? null
      // The weight of the box counts as soon as the palms press, and until they let go.
      const [grip, release] = [stage('lift').start, stage('release').start]
      const box = load ?? (time > grip - 0.3 && time < release + 0.3 ? { pos: [time < grip ? before : after].map((i): Vec3 => [i.x, i.y, i.z])[0], quat: [0, 0, 0, 1] as Pose['quat'] } : null)
      const points: Vec3[] = [body.at]
      if (box) {
        // Once with the weight of the model, and once with the weight that the maker gives.
        const middle = add(box.pos, rotate(box.quat, [0, 0, size[2] / 2]))
        const { z } = time < stage('carry').start ? before : after
        if (load && Math.abs(load.pos[2] - z) > 0.005) points.pop()
        for (const kg of [body.kg, humanoidSpecs[input.robot].weight.value]) points.push(body.at.map((v, k) => (v * kg + middle[k] * weight!) / (kg + weight!)) as Vec3)
      }
      // Room to every edge of the area around both feet, worked out from the corners alone.
      const corners = model.soles.flatMap((s) => {
        const { pos, quat } = frameOf(links, s)
        return s.outline.map(([x, y]) => add(pos, rotate(quat, [x, y, 0])))
      })
      for (const c of points) {
        for (let deg = 0; deg < 360; deg += 3) {
          const [dx, dy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
          const room = Math.max(...corners.map((p) => p[0] * dx + p[1] * dy)) - (c[0] * dx + c[1] * dy)
          if (room < least) [least, at] = [room, time]
        }
      }
    }
    console.log(`balance: at least ${mm(least)} inside the area of the feet, at ${at.toFixed(1)} s`)
    expect(least).toBeGreaterThan(0.01)
  })

  it('holds the box flat between its palms, without slipping on it', () => {
    let [slip, off, tilt] = [0, 0, 0]
    let first: Vec3[] | null = null
    for (const { links, m } of all) {
      if (!m.box) continue
      const back = quatConj(m.box.quat)
      const palms = model.palms.map((p) => frameOf(links, p))
      const seen = palms.map((p) => rotate(back, sub(p.pos, m.box!.pos)))
      first ??= seen
      seen.forEach((p, i) => (slip = Math.max(slip, distance(p, first![i]))))
      // Each palm lies on its side of the box, and looks into it.
      seen.forEach((p, i) => {
        const wide = Math.abs(p[0]) > Math.abs(p[1]) ? 0 : 1
        off = Math.max(off, Math.abs(Math.abs(p[wide]) - size[wide] / 2))
        const into = rotate(back, rotate(palms[i].quat, [0, 0, 1]))
        tilt = Math.max(tilt, Math.acos(Math.min(1, -into[wide] * Math.sign(p[wide]))))
      })
    }
    console.log(`palms: slip ${mm(slip)}, ${mm(off)} off the side of the box, ${tilt.toFixed(6)} rad off square`)
    expect(slip).toBeLessThan(1e-5)
    expect(off).toBeLessThan(1e-5)
    expect(tilt).toBeLessThan(1e-4)
  })

  it('carries the box at its chest, and has it there soon after it is clear of the table', () => {
    const bases = others.map((i) => ({ x: i.x, y: i.y, half: [i.size[0] / 2, i.size[1] / 2] }))
    const clear = ({ m }: Played) => {
      const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => add(m.box!.pos, rotate(m.box!.quat, [(a * size[0]) / 2, (b * size[1]) / 2, 0]))))
      return bases.every((b) => corners.every(([x, y]) => Math.max(Math.abs(x - b.x) - b.half[0], Math.abs(y - b.y) - b.half[1]) > 0.04))
    }
    const shoulders = model.groups.arms.map((arm) => model.links.findIndex((l) => l.joint === arm[0]))
    const { start, seconds } = stage('carry')
    const carried = all.filter((p) => p.time >= start && p.time <= start + seconds)
    const [first, last] = [carried.find(clear)!.time, carried.findLast(clear)!.time]
    let [high, low] = [-Infinity, Infinity]
    for (const { time, m, links } of carried) {
      if (time < first + 1.6 || time > last - 1.6) continue
      const shoulder = Math.min(...shoulders.map((i) => links[i].pos[2]))
      const middle = add(m.box!.pos, rotate(m.box!.quat, [0, 0, size[2] / 2]))[2]
      high = Math.max(high, middle + size[2] / 2 - shoulder)
      low = Math.min(low, middle - links[0].pos[2])
    }
    console.log(`carried: the top is ${mm(-high)} below the shoulders at least, the middle ${mm(low)} above the pelvis, clear of the table ${(first - start).toFixed(1)} s after the start`)
    expect(last - first).toBeGreaterThan(4)
    expect(high).toBeLessThan(-0.05)
    expect(low).toBeGreaterThan(-0.1)
  })

  it('puts the box where it belongs, and never lets it jump', () => {
    const place = ({ m, time }: Played): Pose => m.box ?? { pos: ((i) => [i.x, i.y, i.z] as Vec3)(time < stage('lift').start ? before : after), quat: [0, 0, 0, 1] }
    let far = 0
    all.forEach((p, i) => i && (far = Math.max(far, distance(place(p).pos, place(all[i - 1]).pos))))
    const last = all.findLast((p) => p.m.box)!.m.box!
    const goal = after
    console.log(`box: ${mm(far)} in ${STEP * 1000} ms at most, put down ${mm(distance(last.pos, [goal.x, goal.y, goal.z]))} from its place`)
    expect(far / STEP).toBeLessThan(1.5)
    expect(distance(last.pos, [goal.x, goal.y, goal.z])).toBeLessThan(0.0005)
    expect(norm(rotationError(last.quat, goal.turn === 180 ? [0, 0, 1, 0] : [0, 0, 0, 1]))).toBeLessThan(0.0005)
  })
})

describe.each(['apollo', 'g1'] as const)('%s walks around corners', (robot) => {
  const { stride } = manners[robot]
  const from = { x: 0.3, y: -0.2, a: 0.4 }
  const { steps, end } = footsteps(bodySpots([[0.3, -0.2], [2, 0.4], [1.2, 2], [1.2, 1]], from, 0, stride), stride, 0.4)
  const walk: HumanoidPlan = {
    robot, seconds: end + 0.8, stride, first: feetAt(from, stride.half), steps, posture: [...standing(robot).map((v, i) => (i === 1 ? 0 : v))] as HumanoidPlan['posture'], changes: [],
    arms: [{ kind: 'free', start: 0, seconds: 1, from: hanging(manners[robot]), to: hanging(manners[robot]) }], grip: null, stages: [], box: null, goal: null,
  }
  it('with firm feet, inside its limits and smoothly', () => {
    const all = play(walk)
    const [f, j] = [followFeet(walk, all), followJoints(walk, all)]
    console.log(`${robot}: ${steps.length} steps, slide ${mm(f.slide)}, sink ${mm(f.sink)}, ${(-j.past).toFixed(3)} rad from a limit, ${j.speed.toFixed(2)} rad/s (${j.fastest})`)
    expect(Math.max(...all.map((p) => p.m.off))).toBeLessThan(1e-6)
    expect(f.slide).toBeLessThan(0.001)
    expect(f.sink).toBeLessThan(0.0002)
    expect(f.air).toBe(0)
    // The outer finger joints of the G1 are straight in the hand pose of its maker, which is their very limit.
    expect(j.past).toBeLessThan(1e-9)
    expect(j.speed).toBeLessThan(7)
    expect(joltAt(walk, j.when, j.joint, STEP / 8)).toBeLessThan(j.jolt / 4)
    const last = all.at(-1)!.m.root.pos
    expect(Math.hypot(last[0] - 1.2, last[1] - 1)).toBeLessThan(0.05)
  })
})
