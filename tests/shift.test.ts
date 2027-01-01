/** Production in the app: files, undo, results that follow every change, playback, "what if", and the performance test. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))
import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import { nowText } from '../src/cell/lineWords.ts'
import { borrowCell, currentCell, startHistory, useCell, watchHistory } from '../src/state/cell.ts'
import { lineNow, useLine, watchLine } from '../src/state/line.ts'
import { frameStats, perfText, qualityText } from '../src/state/perf.ts'
import { advancePlay, shownFrame, usePlay, watchPlay } from '../src/state/play.ts'
import { useStudio } from '../src/state/store.ts'

const cell = examples.find((e) => e.id === 'tending')!.cell
/** The production run is loaded only when a panel needs it, and timers do not wait for that. */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(900)
  await vi.dynamicImportSettled()
}
const s = () => useCell.getState()
const line = () => useLine.getState()
let stops: (() => void)[] = []

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }))
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  useStudio.setState({ started: true })
  stops = [watchHistory(), watchPlay(), watchLine()]
  s().open(structuredClone(cell))
  await settle()
  startHistory()
})
afterEach(() => {
  stops.forEach((stop) => stop())
  usePlay.setState({ plan: null, failure: null, stage: null, mode: 'off', time: 0, speed: 1, outdated: false })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('files', () => {
  const reread = (c: object) => readCell(JSON.stringify({ format: 'robot-cell-studio', version: 1, ...c }))
  it('keep the production setup', () => {
    for (const { cell } of examples) {
      const r = readCell(writeCell(cell))
      expect(r.ok && r.cell.line).toEqual(cell.line)
    }
  })
  it('open without one, as all files before did, and survive nonsense in it', () => {
    const { line: _, ...old } = cell
    const r = reread(old)
    expect(r.ok && 'line' in r.cell).toBe(false)
    for (const bad of [null, 7, 'x', [], {}, { from: 1 }]) expect(reread({ ...cell, line: bad }).ok).toBe(true)
    const odd = reread({ ...cell, line: { from: 'conveyor-1', to: 'conveyor-2', machine: 'cnc-1', machining: -5, pace: 99, hours: 'x', belt: null, part: { size: [9, 9, 9] } } })
    expect(odd.ok && odd.cell.line).toMatchObject({ machining: 1, pace: 1, hours: 8, belt: { speed: 0.2, interval: 60 }, part: { make: 'carton', size: [0.2, 0.08, 0.12] } })
  })
})

describe('the production panel', () => {
  it('opens with the example and has its results', () => {
    expect([s().teachOpen, s().teachTab]).toEqual([true, 'line'])
    expect(line().result!.outcome.parts).toBeGreaterThan(300)
    expect(line().outdated).toBe(false)
  })
  it('works everything out again after a change, and undo and redo bring the numbers back', async () => {
    const before = line().result!.outcome.parts
    s().setLine({ ...s().line!, machining: 100 })
    expect(line().outdated).toBe(true)
    await settle()
    const after = line().result!.outcome.parts
    expect(after).toBeLessThan(before)
    s().undo()
    await settle()
    expect([s().line!.machining, line().result!.outcome.parts]).toEqual([45, before])
    s().redo()
    await settle()
    expect([s().line!.machining, line().result!.outcome.parts]).toEqual([100, after])
  })
  it('with breakdowns plays another shift with the same movements, and says what is being repaired', async () => {
    const { kit } = line()
    const calm = line().result!.outcome.parts
    s().setLine({ ...s().line!, faults: { seed: 1, shift: 1, robot: { between: 1, repair: 20 } } })
    await settle()
    expect(line().outdated).toBe(false)
    // Nothing was planned again: these are the same steps, and not only equal ones.
    const steps = (k: typeof kit) => Object.values(k!.acts).map((a) => a.plan.steps)
    steps(line().kit).forEach((own, i) => expect(own).toBe(steps(kit)[i]))
    expect(line().result!.outcome.parts).toBeLessThan(calm)
    const [[from, to]] = line().run!.downs.arm
    usePlay.getState().seek((from + to) / 2)
    const [title, text] = nowText(lineNow()!, s().line!, 'UR10e')
    expect(title).toBe('UR10e is being repaired')
    expect(text).toMatch(/^It goes on in \d+\s(min|s)/)
    s().undo()
    await settle()
    expect(line().result!.outcome.parts).toBe(calm)
  })
  it('tries another value without touching the setup', async () => {
    const own = s().line
    line().setWhat({ key: 'machining', value: 20 })
    await settle()
    expect(line().after!.outcome.parts).toBeGreaterThan(line().result!.outcome.parts)
    expect(s().line).toBe(own)
    expect(s().past).toHaveLength(0)
    line().setWhat(null)
    expect(line().after).toBe(null)
  })
  it('says what is wrong when a station is deleted', async () => {
    s().remove('conveyor-2')
    await settle()
    expect(line().failure!.why).toMatch(/Choose where the parts go/)
    expect(line().result).toBe(null)
    s().undo()
    await settle()
    expect(line().result).not.toBe(null)
  })
})

describe('playback', () => {
  it('runs through the shift, at sixty times the speed too, and leaves the cell alone', () => {
    const items = s().items
    const play = usePlay.getState()
    play.setSpeed(60)
    play.play()
    for (let i = 0; i < 60; i++) advancePlay(1 / 30)
    expect(usePlay.getState().time).toBeCloseTo(120, 3)
    const f = lineNow()!
    expect(f.parts).toBe(1)
    expect(nowText(f, s().line!, 'UR10e')[0]).toMatch(/^UR10e /)
    expect(s().items).toBe(items)
    play.reset()
    expect(shownFrame()).toBe(null)
  })
  it('goes on while a "what if" is worked out', async () => {
    const play = usePlay.getState()
    play.play()
    play.seek(100)
    line().setWhat({ key: 'machining', value: 20 })
    await settle()
    expect(line().after).not.toBe(null)
    expect([usePlay.getState().mode, usePlay.getState().time]).toEqual(['playing', 100])
  })
  it('stops when the setup changes', async () => {
    usePlay.getState().play()
    s().setLine({ ...s().line!, machining: 60 })
    expect(usePlay.getState().mode).toBe('off')
    await settle()
    expect(usePlay.getState().stage).not.toBe('none')
  })
  it('gives the timeline back to the taught task on the other tabs', () => {
    expect(usePlay.getState().stage).not.toBe(null)
    s().set({ teachTab: 'arm' })
    expect(usePlay.getState().stage).toBe(null)
  })
})

describe('the performance test', () => {
  it('measures average, slowest second and slowest frame', () => {
    // Five seconds at 50 FPS, one at 10 FPS, five more at 50 FPS.
    const times = [0]
    const add = (ms: number, n: number) => Array.from({ length: n }, () => times.push(times.at(-1)! + ms))
    add(20, 250)
    add(100, 10)
    add(20, 250)
    const { average, lowest, slowest } = frameStats(times)!
    expect(average).toBeCloseTo(510 / 11, 6)
    expect(lowest).toBeCloseTo(10, 6)
    expect(slowest).toBeCloseTo(100, 6)
    expect(frameStats([0, 20, 40])).toBe(null)
  })
  it('writes a result that can be copied, and says when Auto lowered the level', () => {
    const r = { average: 58.6, lowest: 41.2, slowest: 33.4, quality: 'auto', levels: ['high', 'medium'], card: 'Card X', pixels: '10 × 10' } as const
    expect(qualityText({ ...r, levels: [...r.levels] })).toBe('Medium. Auto lowered it from high during the test')
    const text = perfText({ ...r, levels: [...r.levels] })
    for (const part of ['Average: 59 FPS', 'Lowest: 41 FPS', 'Quality: Medium', 'Graphics card: Card X']) expect(text).toContain(part)
  })
  it('borrows the cell and gives it back with its history', async () => {
    s().setLine({ ...s().line!, machining: 50 })
    await settle()
    const [mine, past] = [writeCell(currentCell()), s().past]
    const back = borrowCell(structuredClone(examples.find((e) => e.id === 'pallet')!.cell))
    expect(s().items.some((i) => i.id === 'pallet-1')).toBe(true)
    await settle()
    back()
    await settle()
    expect(writeCell(currentCell())).toBe(mine)
    expect(s().past).toBe(past)
  })
})
