/** The path in the app: drawing, undo, files, and one timeline for both robots. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/robots/load.ts', () => ({ loadRobot: async () => ({}), loadedRobot: () => ({}) }))
import { examples } from '../src/cell/examples.ts'
import { readCell, writeCell } from '../src/cell/file.ts'
import type { Cell } from '../src/cell/file.ts'
import { START } from '../src/cell/route.ts'
import { currentCell, startHistory, useCell, watchHistory } from '../src/state/cell.ts'
import { advancePlay, shownFrame, usePlay, watchPlay } from '../src/state/play.ts'
import { useStudio } from '../src/state/store.ts'

const cell = examples.find((e) => e.id === 'mobile')!.cell
const fresh = () => structuredClone(cell)
const reread = (c: object) => readCell(JSON.stringify({ format: 'robot-cell-studio', version: 1, ...c }))
const settle = () => vi.advanceTimersByTimeAsync(700)
const s = () => useCell.getState()
let stops: (() => void)[] = []

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }))
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  useStudio.setState({ started: true })
  s().open({ ...fresh(), route: undefined, job: { moves: [] } } as Cell)
  stops = [watchHistory(), watchPlay()]
  await settle()
  s().open(fresh())
  await settle()
  startHistory()
})
afterEach(() => {
  stops.forEach((stop) => stop())
  usePlay.setState({ plan: null, failure: null, mode: 'off', time: 0, outdated: false })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('files', () => {
  it('keep the path, its stations and the links to the arm tasks', () => {
    const r = readCell(writeCell(fresh()))
    expect(r).toMatchObject({ ok: true, lost: 0, dropped: 0 })
    if (!r.ok) return
    expect(r.cell.route).toEqual(cell.route)
    expect(r.cell.job).toEqual(cell.job)
    expect(readCell(writeCell(r.cell))).toEqual(r)
  })

  it('from before the path still open, with nothing added', () => {
    const { route: _, ...old } = fresh()
    const r = reread({ ...old, job: { moves: old.job!.moves.map(({ at: __, ...m }) => m) } })
    expect(r).toMatchObject({ ok: true, lost: 0 })
    if (!r.ok) return
    expect('route' in r.cell).toBe(false)
    expect(r.cell.job!.moves.every((m) => !('at' in m))).toBe(true)
  })

  it('leave out broken points and stations, and say how many', () => {
    const points = [{ x: 'a', y: 1 }, null, { id: 'p1', x: 1, y: 1, stop: { kind: 'dance', seconds: 3 } }, { id: 'p1', x: 2, y: 1, stop: { kind: 'wait', seconds: 1e9 } }, { x: 99, y: 0 }]
    const r = reread({ ...fresh(), route: { points } })
    expect(r).toMatchObject({ ok: true, lost: 3 })
    if (!r.ok) return
    expect(r.cell.route!.points).toHaveLength(2)
    expect(r.cell.route!.points[0]).toEqual({ id: 'p1', x: 1, y: 1 })
    expect(r.cell.route!.points[1]).toMatchObject({ x: 2, stop: { kind: 'wait', seconds: 600 } })
    expect(r.cell.route!.points[1].id).not.toBe('p1')
    // The stations of the arm tasks are gone, so they look for another one.
    expect(r.cell.job!.moves.every((m) => !('at' in m))).toBe(true)
    for (const route of [7, 'x', [], { points: 'no' }, null]) expect(reread({ ...fresh(), route }).ok).toBe(true)
  })

  it('never end up with two mobile robots, or a path without one', () => {
    const mir = cell.items.find((i) => i.kind === 'mir')!
    const two = reread({ ...fresh(), items: [...cell.items, { ...mir, id: 'mir-2', y: 5 }] })
    expect(two).toMatchObject({ ok: true, dropped: 1 })
    expect(two.ok && two.cell.items.filter((i) => i.kind === 'mir').map((i) => i.id)).toEqual(['mir-1'])
    const none = reread({ ...fresh(), items: cell.items.filter((i) => i.kind !== 'mir') })
    expect(none.ok && 'route' in none.cell).toBe(false)
  })
})

describe('drawing', () => {
  const draw = async () => {
    s().open({ ...fresh(), route: undefined, job: { moves: [] } } as Cell)
    s().openPath()
    expect(s().picking).toBe('path')
    s().addPoint(3.02, -0.93)
    s().addPoint(2.98, 2.01)
    await settle()
  }

  it('adds points on the grid and in line with their neighbours', async () => {
    await draw()
    expect(s().route!.points).toEqual([{ id: 'p1', x: 3, y: -1 }, { id: 'p2', x: 3, y: 2 }])
    s().addPoint(3.4, 0.5, 1)
    expect(s().route!.points.map((p) => p.id)).toEqual(['p1', 'p3', 'p2'])
    s().set({ picking: 'path' })
    s().pick('table-1', [0, 0])
    expect(s().route!.points).toHaveLength(3)
    expect(s().toast!.text).toBe('Click a free place on the floor.')
  })

  it('makes one undo step of each change: add, move, delete and station', async () => {
    await draw()
    const seen = [s().route]
    const step = async (act: () => void) => {
      act()
      await settle()
      seen.push(s().route)
    }
    await step(() => s().addPoint(5, 2))
    await step(() => (s().movePoint('p2', 3.1, 2.4, 0), s().movePoint('p2', 3.3, 2.6, 0)))
    await step(() => s().setStop('p2', { kind: 'wait', seconds: 4 }))
    await step(() => s().setStop(START, { kind: 'load', seconds: 2 }))
    await step(() => s().removePoint('p1'))
    expect(new Set(seen.map((r) => JSON.stringify(r))).size).toBe(6)
    for (const want of seen.slice(0, -1).reverse()) {
      s().undo()
      expect(s().route).toEqual(want)
    }
    for (const want of seen.slice(1)) {
      s().redo()
      expect(s().route).toEqual(want)
    }
    expect(currentCell().route).toEqual(seen.at(-1))
  })

  it('allows one MiR250, and takes its path away with it', async () => {
    const count = () => s().items.filter((i) => i.kind === 'mir').length
    s().add('mir')
    s().duplicate('mir-1')
    expect(s().drop('mir', 1, 4)).toBe('mir-1')
    expect(count()).toBe(1)
    expect(s().toast!.text).toContain('One MiR250 per cell')
    s().remove('mir-1')
    expect(s().route).toBe(undefined)
    expect(s().job.moves).toEqual([])
    s().undo()
    expect(s().route).toEqual(cell.route)
    expect(s().job).toEqual(cell.job)
  })

  it('forgets the link when a station goes, and undo brings it back', () => {
    s().setStop('p1', undefined)
    expect(s().job.moves.every((m) => !m.at)).toBe(true)
    s().undo()
    expect(s().job).toEqual(cell.job)
  })
})

describe('one timeline', () => {
  it('plays, pauses, scrubs and changes speed for both robots', async () => {
    const { plan, seek, play, pause, setSpeed, reset } = usePlay.getState()
    expect(plan!.mir).toBeDefined()
    const mir = () => shownFrame()!.items.find((i) => i.kind === 'mir')!
    play()
    advancePlay(3)
    const x = mir().x
    expect(x).toBeLessThan(3.9)
    setSpeed(2)
    advancePlay(1)
    expect(usePlay.getState().time).toBeCloseTo(5, 6)
    expect(mir().x).toBeLessThan(x)
    pause()
    expect(advancePlay(1)).toBe(false)
    seek(1e9)
    expect(mir().x).toBeCloseTo(4.3, 6)
    expect(mir().y).toBeCloseTo(1.1, 6)
    expect(shownFrame()!.items.find((i) => i.id === 'box-1')!.x).toBeGreaterThan(4)
    seek(3)
    expect(mir().x).toBeCloseTo(x, 9)
    // The cell itself has not changed, and Reset shows it again.
    expect(s().items).toEqual(cell.items)
    reset()
    expect(shownFrame()).toBe(null)
    setSpeed(1)
  })

  it('plans again when the path changes, and plans a path without any arm task', async () => {
    const before = usePlay.getState().plan!.seconds
    s().setStop('p4', { kind: 'unload', seconds: 20, marker: true })
    expect(usePlay.getState().outdated).toBe(true)
    await settle()
    expect(usePlay.getState().plan!.seconds).toBeCloseTo(before + 15, 6)
    s().setMoves([])
    await settle()
    expect(usePlay.getState().plan!.loads).toEqual([])
    expect(usePlay.getState().plan!.mir!.waits.arm).toBe(0)
    s().setRoute({ points: [] })
    await settle()
    expect(usePlay.getState()).toMatchObject({ plan: null, failure: null, mode: 'off' })
  })
})
