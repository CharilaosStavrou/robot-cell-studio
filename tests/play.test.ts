/** The taught task in the state of the app: teaching, undo, files, outdated plans and playback. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))

import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { GRIPPER_CLOSED, gripAngle } from '../src/robots/models.ts'
import { useCell } from '../src/state/cell.ts'
import { advancePlay, shownFrame, usePlay, watchPlay } from '../src/state/play.ts'
import { useStudio } from '../src/state/store.ts'
import { part, table } from './task.ts'

const cell = () => useCell.getState()
const play = () => usePlay.getState()
const studio = () => useStudio.getState()
const plays = examples.find((e) => e.id === 'pallet')!
const small = (): Cell => ({
  name: 'Two tables',
  robot: { model: 'ur5e', gripper: true, closed: false, joints: [-Math.PI, -1.396, 2.007, -2.182, -Math.PI / 2, 0], x: 0, y: 0, turn: 0 },
  items: [table(1, 0.1, -0.62), table(2, 0.1, 0.62), part(1, 0.15, -0.5), part(2, -0.05, -0.5)],
})
/** Lets the undo step (350 ms) and the replanning (250 ms) happen. There is no worker here, so planning is immediate. */
const settle = () => vi.advanceTimersByTimeAsync(700)

let stop = () => {}
/** True while the app waits for the next frame, so while its clock runs. */
let ticking = false
beforeAll(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  // The test moves the time itself.
  vi.stubGlobal('requestAnimationFrame', () => ((ticking = true), 1))
  vi.stubGlobal('cancelAnimationFrame', () => (ticking = false))
  useStudio.setState({ started: true })
  stop = watchPlay()
})
afterAll(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
beforeEach(async () => {
  play().reset()
  cell().open(small())
  await settle()
})

describe('teaching', () => {
  it('takes two clicks: the part, then the destination', async () => {
    cell().openTeach()
    expect(cell().picking).toBe('job-part')
    cell().pick('box-1', [0.15, -0.5])
    expect(cell()).toMatchObject({ picking: 'job-spot', draft: 'box-1' })
    cell().pick('table-2', [0.1, 0.5])
    expect(cell().job.moves).toHaveLength(1)
    expect(cell().job.moves[0]).toMatchObject({ part: 'box-1', to: 'table-2' })
    expect(cell().picking).toBeNull()
    await settle()
    expect(play().failure).toBeNull()
    expect(play().plan!.steps.map((s) => s.kind)).toEqual(['approach', 'grip', 'lift', 'move', 'place', 'release', 'retreat', 'return'])
  })

  it('undoes and redoes every change of the task', async () => {
    const seen = [JSON.stringify(cell().job)]
    const change = async (f: () => void) => {
      f()
      await settle()
      seen.push(JSON.stringify(cell().job))
    }
    await change(() => cell().teach('box-1', 'table-2', [0.1, 0.5]))
    await change(() => cell().teach('box-2', 'table-2', [-0.15, 0.5]))
    await change(() => cell().setMoves(cell().job.moves.toReversed()))
    await change(() => cell().setMoves(cell().job.moves.map((m, i) => (i ? m : { ...m, turn: 90 }))))
    await change(() => cell().setMoves(cell().job.moves.slice(0, 1)))
    expect(new Set(seen).size).toBe(6)
    for (const was of seen.slice(0, -1).reverse()) {
      cell().undo()
      expect(JSON.stringify(cell().job)).toBe(was)
    }
    for (const was of seen.slice(1)) {
      cell().redo()
      expect(JSON.stringify(cell().job)).toBe(was)
    }
  })

  it('takes a part out of the task together with the part itself, and undo brings both back', async () => {
    cell().teach('box-1', 'table-2', [0.1, 0.5])
    await settle()
    cell().remove('box-1')
    expect(cell().job.moves).toEqual([])
    await settle()
    expect(play().plan).toBeNull()
    cell().undo()
    expect(cell().job.moves).toHaveLength(1)
    expect(cell().items.some((i) => i.id === 'box-1')).toBe(true)
  })
})

describe('a plan and its cell', () => {
  it('is outdated at once when the cell changes, stops playing, and is made again', async () => {
    cell().teach('box-1', 'table-2', [0.1, 0.5])
    await settle()
    const before = play().plan!
    play().play()
    advancePlay(2)
    expect(shownFrame()).not.toBeNull()
    cell().setItems(cell().items.map((i) => (i.id === 'table-2' ? { ...i, y: 0.7 } : i)))
    expect(play()).toMatchObject({ outdated: true, mode: 'off' })
    expect(shownFrame()).toBeNull()
    play().play() // must not start an old plan
    expect(play().mode).toBe('off')
    await settle()
    expect(play().outdated).toBe(false)
    expect(play().plan).not.toBe(before)
  })

  it('is made again for another arm, and says why when that one cannot do it', async () => {
    cell().setItems(cell().items.map((i) => (i.id === 'box-1' ? { ...i, weight: 3 } : i)))
    cell().teach('box-1', 'table-2', [0.1, 0.5])
    await settle()
    expect(play().plan?.robot).toBe('ur5e')
    await studio().selectRobot('panda')
    await settle()
    expect(play().plan).toBeNull()
    expect(play().failure).toMatchObject({ cause: 'load', move: 0 })
    expect(play().fixes!.length).toBeGreaterThan(0)
    play().play()
    expect(play().mode).toBe('off')
  })
})

describe('playing the example', () => {
  it('keeps its clock running when nothing else changes after the start', async () => {
    cell().open(structuredClone(plays.cell))
    await studio().selectRobot('ur10e')
    await settle()
    expect(play().plan).not.toBeNull()
    ticking = false
    // The last change of all is the one that starts it, as with the stored plan of an example.
    usePlay.setState({ wanted: true })
    expect(play().mode).toBe('playing')
    expect(ticking).toBe(true)
  })

  it('plays after one click, carries the parts with real finger widths, and reset puts everything back', async () => {
    cell().open(structuredClone(plays.cell))
    play().playWhenReady()
    await studio().selectRobot('ur10e')
    await settle()
    expect(play().failure).toBeNull()
    expect(play().mode).toBe('playing')
    const plan = play().plan!
    const items = JSON.stringify(cell().items)
    const joints = studio().goal.slice()
    const carried = new Set<string>()
    while (advancePlay(0.05)) {
      const { held, grip, step } = shownFrame()!
      if (!held) continue
      carried.add(held.id)
      const width = Math.min(...plan.worlds[0].find((i) => i.id === held.id)!.size.slice(0, 2))
      expect(grip).toBeCloseTo(gripAngle(width), 6)
      expect(grip).toBeLessThan(GRIPPER_CLOSED)
      expect(['lift', 'move', 'place']).toContain(plan.steps[step].kind)
    }
    expect([...carried]).toEqual(['box-1', 'box-2', 'box-3'])
    expect(play()).toMatchObject({ mode: 'paused', time: plan.seconds })
    const top = shownFrame()!.items.filter((i) => i.kind === 'box').map((i) => i.z)
    expect(new Set(top).size).toBe(1)
    expect(top[0]).toBeCloseTo(0.144, 6)
    play().reset()
    expect(shownFrame()).toBeNull()
    expect(play().time).toBe(0)
    expect(JSON.stringify(cell().items)).toBe(items)
    expect(studio().goal).toEqual(joints)
  })

  it('scrubs, and keeps to the speed that was chosen', async () => {
    cell().teach('box-1', 'table-2', [0.1, 0.5])
    await settle()
    play().seek(3)
    expect(play()).toMatchObject({ mode: 'paused', time: 3 })
    play().play()
    for (const speed of [0.25, 1, 4]) {
      play().setSpeed(speed)
      const { time } = play()
      advancePlay(0.1)
      expect(play().time - time).toBeCloseTo(0.1 * speed, 9)
    }
    play().setSpeed(1)
    play().seek(1e9)
    expect(play().time).toBe(play().plan!.seconds)
    play().seek(-5)
    expect(play().time).toBe(0)
  })
})

describe('files', () => {
  it('keeps the task through export and import', () => {
    const read = readCell(writeCell(plays.cell))
    expect(read).toMatchObject({ ok: true, lost: 0 })
    if (read.ok) expect(read.cell.job).toEqual(plays.cell.job)
  })

  it('opens a file from before tasks existed', async () => {
    const { job, ...old } = JSON.parse(writeCell(plays.cell))
    expect(job.moves).toHaveLength(3)
    const read = readCell(JSON.stringify(old))
    expect(read).toMatchObject({ ok: true, lost: 0, cell: { job: { moves: [] } } })
    if (!read.ok) return
    cell().open(read.cell)
    await settle()
    expect(play()).toMatchObject({ plan: null, failure: null, planning: false })
  })

  it('leaves out moves that do not match the cell, and counts them', () => {
    const data = JSON.parse(writeCell(plays.cell))
    data.job.moves = [data.job.moves[0], { part: 'box-9', to: 'pallet-1', x: 0, y: 0 }, { part: 'box-2', to: 'fence-1', x: 0, y: 0 }, 'x', { ...data.job.moves[1], x: 'far', turn: 33 }]
    const read = readCell(JSON.stringify(data))
    expect(read).toMatchObject({ ok: true, lost: 3 })
    if (read.ok) expect(read.cell.job!.moves[1]).toMatchObject({ part: 'box-2', x: 0, turn: 0 })
    for (const job of [null, 7, [], { moves: 'all' }]) expect(readCell(JSON.stringify({ ...data, job })).ok).toBe(true)
  })
})
