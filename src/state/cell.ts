/**
 * The cell being edited, its undo history and what is kept in the browser. The arm's pose
 * lives in the studio store; a snapshot joins the two, so undo covers both.
 */
import { create } from 'zustand'
import { ROBOT, armHits, itemsOverlap, overlaps, overlapsRobot } from '../cell/check.ts'
import type { ArmHits, Place } from '../cell/check.ts'
import { tidy } from '../cell/costFields.ts'
import type { Cost } from '../cell/costFields.ts'
import { readCell, writeCell } from '../cell/file.ts'
import type { Cell } from '../cell/file.ts'
import { freeSpotOn, onSurface } from '../cell/fit.ts'
import type { Task } from '../cell/fit.ts'
import { MAX_MOVES, easySpot, itemsAfter, spotNear, validMoves } from '../cell/job.ts'
import type { Job, Move } from '../cell/job.ts'
import { guessLine } from '../cell/line.ts'
import type { Line } from '../cell/line.ts'
import { humanoidOf, isHumanoid, isSole, itemName, newItem, nextId, surfaces, toItem, wrapTurn } from '../cell/items.ts'
import type { Item, Kind } from '../cell/items.ts'
import { GRID, freeSpot, moveItem, onFloor, rectOf, removeItem, resizeItem, restHeight, ridersOf, snap } from '../cell/place.ts'
import type { Guide } from '../cell/place.ts'
import { MAX_POINTS, START, mirOf, nextPointId, withStop } from '../cell/route.ts'
import type { Point, Route, Stop } from '../cell/route.ts'
import { nameIn } from '../cell/words.ts'
import { useStudio } from './store.ts'

const CELL_KEY = 'rcs-cell'
const BROKEN_KEY = 'rcs-cell-unreadable'
const SAVED_KEY = 'rcs-saved-cells'
const MAX_UNDO = 100

export interface SavedCell {
  name: string
  /** ISO time of the last save. */
  saved: string
  cell: Cell
}

interface CellState {
  name: string
  items: Item[]
  place: Place
  /** Id of the selected item, or ROBOT for the robot with its stand. */
  selected: string | null
  view: '3d' | '2d'
  snapping: boolean
  /** Lines shown while something snaps into place. */
  guides: Guide[]
  /** Id of what is being dragged. */
  moving: string | null
  past: Cell[]
  future: Cell[]
  /** A short message for the user; `n` makes every one new. */
  toast: { text: string; bad: boolean; n: number } | null
  /** The part and destination for "Which robot fits?". */
  task: Task | null
  /** Is that panel open, and does it wait for a click in the view? */
  fitOpen: boolean
  picking: 'part' | 'spot' | 'job-part' | 'job-spot' | 'path' | null
  /** What the arm was taught, and the part of the next move while its destination is still open. */
  job: Job
  draft: string | null
  /** Which move of the list is opened. */
  row: number | null
  /** Who does the next part that is taught, when the cell has a humanoid. */
  doer: 'arm' | 'humanoid'
  /** Where the mobile robot drives, and the point of it that is selected. */
  route: Route | undefined
  point: string | null
  /** How the cell produces parts, once that has been set up. */
  line: Line | undefined
  /** The prices and needs that were typed in for the comparison. */
  cost: Cost | undefined
  /** What the task panel shows: one of the robots, or the whole line. */
  teachTab: 'arm' | 'mobile' | 'line'
  /** Is the task panel with its timeline open? */
  teachOpen: boolean

  add: (kind: Kind) => void
  /** Puts a new item under the pointer and returns its id. */
  drop: (kind: Kind, x: number, y: number) => string
  move: (id: string, x: number, y: number, pull: number) => void
  turn: (id: string, turn: number) => void
  resize: (id: string, size: Item['size']) => void
  /** Changes what a part is: its weight, looks and size. */
  editPart: (id: string, patch: Pick<Item, 'weight'> & Partial<Pick<Item, 'make' | 'size'>>) => void
  duplicate: (id: string) => void
  remove: (id: string) => void
  commit: () => void
  undo: () => void
  redo: () => void
  open: (cell: Cell) => void
  clear: () => void
  importText: (text: string) => boolean
  rename: (name: string) => void
  say: (text: string, bad?: boolean) => void
  openFit: (part?: string) => void
  setPart: (id: string) => void
  /** Without a point, the free spot nearest the middle is used. The point is in the cell frame. */
  setDestination: (id: string, point?: [number, number]) => void
  /** Answers a click while the panel waits for one. */
  pick: (id: string, point?: [number, number]) => void
  openTeach: () => void
  closeTeach: () => void
  /** Changes the taught moves as one undo step. */
  setMoves: (moves: Move[]) => void
  /** Teaches one more move: a part, and a point of the cell on what it goes to. */
  teach: (part: string, to: string, point?: [number, number]) => void
  /** Changes the path as one undo step. Moves whose station is gone look for another one. */
  setRoute: (route: Route) => void
  /** Adds a point at the end of the path, or after the point with this index, the start being 0. */
  addPoint: (x: number, y: number, after?: number) => string | null
  /** Drags a point. It snaps to the grid and in line with its neighbours. */
  movePoint: (id: string, x: number, y: number, pull: number) => void
  removePoint: (id: string) => void
  setStop: (id: string, stop: Stop | undefined) => void
  /** Shows the mobile robot in the task panel, and waits for points when it has no path yet. */
  openPath: () => void
  /** Changes the production setup as one undo step. */
  setLine: (line: Line | undefined) => void
  /** Changes the numbers of the cost as one undo step. */
  setCost: (cost: Cost) => void
  /** Sets production up for what stands in the cell. False when something is missing. */
  startLine: () => boolean
  /** Puts other items in the cell as one undo step. */
  setItems: (items: Item[]) => void
  set: (patch: Partial<Pick<CellState, 'point' | 'row' | 'teachTab' | 'draft' | 'doer' | 'selected' | 'view' | 'snapping' | 'guides' | 'moving' | 'toast' | 'fitOpen' | 'picking'>>) => void
}

/** On the grid, or in line with a neighbour when it is close to that. */
function inLine(x: number, y: number, near: readonly { x: number; y: number }[], pull: number) {
  const along = (v: number, others: number[]) => {
    const best = others.filter((o) => Math.abs(o - v) <= pull).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0]
    return onFloor(best ?? Math.round(v / GRID) * GRID)
  }
  return { x: along(x, near.map((p) => p.x)), y: along(y, near.map((p) => p.y)) }
}
const hasTask = (cell: Cell) => Boolean(cell.job?.moves.length || cell.route?.points.length || cell.line)
const firstTab = (cell: Cell) => (cell.line && !cell.job?.moves.length ? 'line' : 'arm')

const HOME: Place = { x: 0, y: 0, turn: 0 }

/** Everything undo has to bring back. */
function capture(): Cell {
  const { name, items, place, task, job, route, line, cost } = useCell.getState()
  const { robotId, gripper, hand, closed, goal } = useStudio.getState()
  return { name, items, robot: { model: robotId, gripper, ...(hand && { hand }), closed, joints: goal, ...place }, task, job, ...(route && { route }), ...(line && { line }), ...(cost && { cost }) }
}
// The question in "Which robot fits?" is not part of an undo step, but what the arm was taught is.
// The values of the robot count, not the order that somebody wrote them in.
const key = ({ items, robot: { model, gripper, hand, closed, joints, x, y, turn }, job, route, line, cost }: Cell) =>
  JSON.stringify([items, [model, gripper, hand ?? null, closed, joints, x, y, turn], job?.moves ?? [], route ?? null, line ?? null, cost ?? null])

function restore({ name, items, robot, task: kept, job, route, line, cost }: Cell) {
  const { selected, task, point } = useCell.getState()
  const keep = selected === ROBOT || items.some((i) => i.id === selected)
  useCell.setState({
    name,
    items,
    place: { x: robot.x, y: robot.y, turn: robot.turn },
    selected: keep ? selected : null,
    task: items.some((i) => i.id === task?.part) ? task : (kept ?? null),
    job: job ?? { moves: [] },
    route,
    line,
    cost,
    point: point === START || route?.points.some((p) => p.id === point) ? point : null,
    draft: null,
    guides: [],
    moving: null,
    doer: humanoidOf(items) ? (job?.moves.at(-1) ? (job.moves.at(-1)!.by ?? 'arm') : useCell.getState().doer) : 'arm',
  })
  const studio = useStudio.getState()
  studio.setArm(studio.robotId === robot.model ? robot.joints : studio.goal, robot.gripper, robot.closed, robot.hand)
  if (studio.robotId !== robot.model) void studio.selectRobot(robot.model, robot.joints)
}

const read = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null // storage can be blocked
  }
}
const write = (k: string, text: string) => {
  try {
    localStorage.setItem(k, text)
    return true
  } catch {
    return false
  }
}
/** Keeps the open cell, so that closing the page loses nothing. */
const autosave = (cell: Cell) => write(CELL_KEY, writeCell(cell))

/** The state the next change is compared with. */
let committed: Cell | null = null
/** While the performance test shows an example, nothing it does is a change of the user's cell. */
let borrowed = false

export const useCell = create<CellState>((set, get) => {
  const fits = (candidate: Item, others: readonly Item[]) =>
    !overlapsRobot(candidate, get().place) && !others.some((o) => itemsOverlap(candidate, o))
  /** Applies one finished change. */
  const finish = (patch: Partial<CellState>) => {
    get().commit()
    set(patch)
    get().commit()
  }

  /** The one there is already, of a kind that a cell can have only one of. */
  const sole = (kind: Kind) => (isHumanoid(kind) ? humanoidOf(get().items) : isSole(kind) ? get().items.find((i) => i.kind === kind) : undefined)
  const onlyOne = (known: Item) => {
    set({ selected: known.id })
    get().say(!isHumanoid(known.kind) ? `One ${itemName(known)} per cell for now. This is the one you have.` : `One humanoid per cell for now. You have the ${itemName(known)}. Its panel lets you change it for the other one.`)
  }
  /** A path without its robot, or a move to a station that is gone, would mean nothing. */
  const linked = (moves: Move[], route: Route | undefined) => {
    const known = new Set([...(route?.start ? [START] : []), ...(route?.points.flatMap((p) => (p.stop ? p.id : [])) ?? [])])
    return moves.some((m) => m.at && !known.has(m.at)) ? moves.map(({ at, ...m }): Move => (at && known.has(at) ? { ...m, at } : m)) : moves
  }

  return {
    name: 'My cell',
    items: [],
    place: HOME,
    selected: null,
    view: '3d',
    snapping: true,
    guides: [],
    moving: null,
    past: [],
    future: [],
    toast: null,
    task: null,
    fitOpen: false,
    picking: null,
    job: { moves: [] },
    draft: null,
    doer: 'arm',
    route: undefined,
    line: undefined,
    cost: undefined,
    point: null,
    row: null,
    teachTab: 'arm',
    teachOpen: false,

    add(kind) {
      const { items, place, selected } = get()
      const known = sole(kind)
      if (known) return onlyOne(known)
      const item = newItem(kind, items, place.x + 0.75, place.y)
      if (isHumanoid(kind)) item.x = place.x + 1.8
      if (kind === 'fence') item.y = place.y - 1.2
      if (kind === 'box') {
        // A part belongs on something: the selected item, or the first one that can hold it.
        const holds = (i: Item) => i.kind !== 'box' && surfaces(i).length > 0
        const under = items.find((i) => i.id === selected && holds(i)) ?? items.find(holds)
        if (under) Object.assign(item, { x: under.x, y: under.y, turn: under.turn })
      }
      const placed = freeSpot(item, items, (c) => fits(c, items))
      finish({ items: [...items, placed], selected: placed.id, ...(isHumanoid(kind) && { doer: 'humanoid' }) })
    },

    drop(kind, x, y) {
      const known = sole(kind)
      if (known) {
        onlyOne(known)
        return known.id
      }
      get().commit()
      const { items } = get()
      const item = newItem(kind, items, onFloor(x), onFloor(y))
      item.z = restHeight(item, items)
      set({ items: [...items, item], selected: item.id, ...(isHumanoid(kind) && { doer: 'humanoid' }) })
      return item.id
    },

    move(id, x, y, pull) {
      const { items, place, snapping } = get()
      const item = items.find((i) => i.id === id)
      const riders = ridersOf(id, items)
      const robot = { x: place.x, y: place.y, half: [0.25, 0.25] as [number, number] }
      const others = items.filter((i) => i.id !== id && !riders.has(i.id)).map(rectOf)
      const mine = item ? { ...rectOf(item), x, y } : { ...robot, x, y }
      const to = snapping ? snap(mine, item ? [...others, robot] : others, pull) : { x, y, guides: [] }
      if (item) set({ items: moveItem(items, id, to), guides: to.guides })
      else if (id === ROBOT) set({ place: { ...place, x: onFloor(to.x), y: onFloor(to.y) }, guides: to.guides })
    },

    turn(id, turn) {
      const { items, place } = get()
      if (id === ROBOT) set({ place: { ...place, turn: wrapTurn(turn) } })
      else set({ items: moveItem(items, id, { turn }) })
    },

    resize: (id, size) => set({ items: resizeItem(get().items, id, size) }),

    editPart(id, { weight, make, size }) {
      const { items } = get()
      const sized = size ? resizeItem(items, id, size) : items
      set({ items: sized.map((i) => (i.id === id ? { ...i, weight, make: make ?? i.make } : i)) })
    },

    duplicate(id) {
      const { items } = get()
      const source = items.find((i) => i.id === id)
      if (!source) return
      if (sole(source.kind)) return onlyOne(source)
      const copy = { ...source, id: nextId(source.kind, items) }
      const placed = freeSpot(copy, items, (c) => fits(c, items) && Math.abs(c.z - source.z) < 0.002)
      finish({ items: [...items, placed], selected: placed.id })
    },

    remove(id) {
      const { items } = get()
      if (!items.some((i) => i.id === id)) return
      const { job, say, route } = get()
      const left = removeItem(items, id)
      const path = mirOf(left) ? route : undefined
      const valid = validMoves(job.moves, left)
      const moves = linked(valid, path)
      const gone = job.moves.length - moves.length
      finish({ items: left, route: path, point: path ? get().point : null, selected: null, guides: [], moving: null, ...(moves.length < job.moves.length || moves !== valid ? { job: { moves } } : {}) })
      if (gone > 0 && humanoidOf(items) && !humanoidOf(left)) say(`${gone === 1 ? 'The part it was taught was' : `The ${gone} parts it was taught were`} taken out of the task too. Undo brings back both.`)
      else if (path !== route) say('Its path was deleted too. Undo brings back both.')
      else if (gone > 0) say(`${gone === 1 ? '1 part was' : `${gone} parts were`} taken out of the task too. Undo brings back both.`)
    },

    commit() {
      if (borrowed) return
      if (useStudio.getState().loading) return // the robot of this cell is not there yet
      const now = capture()
      if (committed && key(now) === key(committed)) return
      if (committed) set({ past: [...get().past.slice(1 - MAX_UNDO), committed], future: [] })
      committed = now
      autosave(now)
    },

    undo() {
      get().commit()
      const { past, future } = get()
      const back = past.at(-1)
      if (!back || !committed) return
      set({ past: past.slice(0, -1), future: [committed, ...future] })
      committed = back
      restore(back)
      autosave(back)
    },

    redo() {
      get().commit()
      const { past, future } = get()
      const next = future[0]
      if (!next || !committed) return
      set({ past: [...past, committed], future: future.slice(1) })
      committed = next
      restore(next)
      autosave(next)
    },

    open(cell) {
      get().commit()
      if (committed) set({ past: [...get().past.slice(1 - MAX_UNDO), committed], future: [] })
      committed = cell
      restore(cell)
      autosave(cell)
      set({ selected: null, task: cell.task ?? null, fitOpen: false, picking: null, point: null, row: null, teachTab: firstTab(cell), teachOpen: hasTask(cell) })
      useStudio.getState().resetView()
    },

    clear() {
      const { robot } = capture()
      get().open({ name: 'My cell', items: [], robot: { ...robot, ...HOME } })
    },

    importText(text) {
      const result = readCell(text)
      if (!result.ok) {
        get().say(`${result.message} Your cell has not changed.`, true)
        return false
      }
      get().open(result.cell)
      const { lost, dropped } = result
      const more = dropped ? '. It has more than one MiR250, humanoid or battery station. Only the first was kept' : ''
      get().say(`Opened "${result.cell.name}"${lost ? `. ${lost} ${lost === 1 ? 'step' : 'steps'} of its task did not match the cell and ${lost === 1 ? 'was' : 'were'} left out` : ''}${more}`)
      return true
    },

    rename(name) {
      set({ name: name.trim().slice(0, 60) || 'My cell' })
      const now = capture()
      if (committed) committed = { ...committed, name: now.name }
      autosave(now)
    },

    say: (text, bad = false) => set({ toast: { text, bad, n: (get().toast?.n ?? 0) + 1 } }),
    set: (patch) => set(patch),

    openFit(part) {
      const { task, items, selected } = get()
      const boxes = items.filter((i) => i.kind === 'box')
      const known = boxes.some((b) => b.id === task?.part)
      const first = part ?? boxes.find((b) => b.id === selected)?.id ?? (known ? task!.part : boxes[0]?.id)
      set({ fitOpen: true, teachOpen: false, picking: null })
      if (first) get().setPart(first)
    },

    setPart(id) {
      const { task, items } = get()
      // The destination stays, unless it is this part or gone.
      const to = items.find((i) => i.id === task?.to && i.id !== id)
      set({ task: to ? { ...task!, part: id } : { part: id, to: null, x: 0, y: 0 }, picking: to ? null : 'spot' })
      autosave(capture())
    },

    setDestination(id, point) {
      const { task, items } = get()
      const [part, to] = [task?.part, id].map((i) => items.find((o) => o.id === i))
      if (!part || !to || part === to || !surfaces(to).length) return
      const [x, y] = point ? onSurface(part, to, ...toItem(to, ...point)) : freeSpotOn(part, to, items)
      set({ task: { part: part.id, to: id, x, y }, picking: null })
      autosave(capture())
    },

    pick(id, point) {
      if (get().picking === 'path') {
        const under = get().items.find((i) => i.id === id)
        // A click on the robot itself or on something flat still means the floor below.
        if (under?.kind === 'mir' || under?.kind === 'box') return
        return get().say('Click a free place on the floor.')
      }
      const { picking, items, say, setPart, setDestination, task, draft, teach } = get()
      const item = items.find((i) => i.id === id)
      const teaching = picking === 'job-part' || picking === 'job-spot'
      if (picking === 'part' || picking === 'job-part') {
        if (item?.kind !== 'box') say('Click a box. Only boxes can be picked up.')
        else if (teaching) set({ draft: id, picking: 'job-spot' })
        else setPart(id)
      } else if (picking) {
        if (!item || !surfaces(item).length) say('Nothing can stand there. Click a table, a conveyor or a pallet.')
        else if (id === (teaching ? draft : task?.part)) say('That is the part itself. Click where it should go.')
        else if (teaching) teach(draft!, id, point)
        else setDestination(id, point)
      }
    },

    openTeach() {
      const { items, job, line } = get()
      const production = line !== undefined && job.moves.length === 0
      const first = !production && job.moves.length === 0 && items.some((i) => i.kind === 'box')
      set({ teachOpen: true, teachTab: production ? 'line' : 'arm', fitOpen: false, selected: null, draft: null, point: null, picking: first ? 'job-part' : null, ...(!humanoidOf(items) && { doer: 'arm' }) })
    },
    closeTeach: () => set({ teachOpen: false, picking: null, draft: null, point: null, row: null }),

    setMoves: (moves) => finish({ job: { moves: moves.slice(0, MAX_MOVES) } }),

    setRoute(route) {
      const { job, point } = get()
      const moves = linked(job.moves, route)
      const next = route.points.length || route.start ? route : undefined
      finish({
        route: next,
        point: point === START || route.points.some((p) => p.id === point) ? point : null,
        ...(moves !== job.moves && { job: { moves } }),
      })
    },
    addPoint(x, y, after) {
      const { route = { points: [] }, say, setRoute, snapping } = get()
      if (route.points.length >= MAX_POINTS) {
        say(`A path can have up to ${MAX_POINTS} points.`)
        return null
      }
      const { points } = route
      const at = after ?? points.length
      const near = [at === 0 ? mirOf(get().items) : points[at - 1], points[at]].flatMap((p) => p ?? [])
      const spot = snapping ? inLine(x, y, near, 0.12) : { x: onFloor(x), y: onFloor(y) }
      const point: Point = { id: nextPointId(points), x: spot.x, y: spot.y }
      setRoute({ ...route, points: [...points.slice(0, at), point, ...points.slice(at)] })
      return point.id
    },
    movePoint(id, x, y, pull) {
      const { route, snapping, items } = get()
      const i = route?.points.findIndex((p) => p.id === id) ?? -1
      if (!route || i < 0) return
      const near = [i === 0 ? mirOf(items) : route.points[i - 1], route.points[i + 1]].flatMap((p) => p ?? [])
      const spot = snapping && pull > 0 ? inLine(x, y, near, pull) : { x: onFloor(x), y: onFloor(y) }
      set({ route: { ...route, points: route.points.map((p, k) => (k === i ? { ...p, ...spot } : p)) } })
    },
    removePoint(id) {
      const { route, setRoute } = get()
      if (route) setRoute({ ...route, points: route.points.filter((p) => p.id !== id) })
      set({ point: null })
    },
    setStop: (id, stop) => get().setRoute(withStop(get().route ?? { points: [] }, id, stop)),
    openPath() {
      const { route, items } = get()
      const empty = !route?.points.length && mirOf(items) !== undefined
      set({ teachOpen: true, teachTab: 'mobile', fitOpen: false, selected: null, draft: null, point: null, picking: empty ? 'path' : null })
      if (empty) useStudio.getState().resetView()
    },

    setLine: (line) => finish({ line }),
    setCost: (cost) => finish({ cost: tidy(cost) }),
    startLine() {
      const { items, place, route, setLine } = get()
      // A humanoid does the line when it was the one that was taught last.
      const line = guessLine(items, place, route, get().doer === 'humanoid' && humanoidOf(items) ? 'humanoid' : undefined) ?? guessLine(items, place, route)
      if (line) setLine(line)
      return line !== null
    },

    setItems: (items) => finish({ items, guides: [], moving: null }),

    teach(id, toId, point) {
      const { items, job, say, setMoves } = get()
      if (job.moves.length >= MAX_MOVES) return say(`A task can have up to ${MAX_MOVES} parts.`)
      // By then the parts taught before are where they were taken.
      const world = itemsAfter(items, job.moves)
      const [part, to] = [id, toId].map((i) => world.find((o) => o.id === i))
      if (!part || !to || part === to || !surfaces(to).length) return
      const { at } = surfaces(to)[0]
      const me = humanoidOf(world)
      const by = get().doer === 'humanoid' && me ? 'humanoid' : undefined
      const want = point ? toItem(to, ...point) : at
      const [x, y] = spotNear(part, to, ...(by ? easySpot(part, to, want, [me!.x, me!.y]) : want), world, by)
      setMoves([...job.moves, { part: id, to: toId, x: onFloor(x), y: onFloor(y), turn: 0, ...(by && { by }) }])
      set({ picking: null, draft: null, teachOpen: true, teachTab: 'arm' })
    },
  }
})

/** The current cell, ready to be written to a file. */
export function currentCell(): Cell {
  useCell.getState().commit()
  return capture()
}

/** Cells saved by name in this browser. An entry that cannot be read is left out. */
export function savedCells(): SavedCell[] {
  try {
    const list: unknown = JSON.parse(read(SAVED_KEY) ?? '[]')
    if (!Array.isArray(list)) return []
    return list.flatMap((entry) => {
      const result = readCell(JSON.stringify(entry?.cell ?? null))
      return result.ok ? [{ name: result.cell.name, saved: String(entry.saved), cell: result.cell }] : []
    })
  } catch {
    return []
  }
}
const keepSaved = (list: SavedCell[]) =>
  write(SAVED_KEY, JSON.stringify(list.map((s) => ({ saved: s.saved, cell: JSON.parse(writeCell(s.cell)) }))))

/** Saves under the name of the cell, replacing one with the same name. False when the browser refuses. */
export function saveCell(cell: Cell): boolean {
  const others = savedCells().filter((s) => s.name !== cell.name)
  return keepSaved([{ name: cell.name, saved: new Date().toISOString(), cell }, ...others])
}
export const forgetCell = (name: string) => keepSaved(savedCells().filter((s) => s.name !== name))

/** Brings back the cell of the last visit. Returns the robot to load. */
export function resumeCell() {
  const text = read(CELL_KEY)
  const result = text === null ? null : readCell(text)
  if (result?.ok) restoreFirst(result.cell)
  else if (text !== null) {
    write(BROKEN_KEY, text)
    useCell.getState().say('Your last cell could not be read, so this is a new one.', true)
  }
}
function restoreFirst(cell: Cell) {
  const { robot } = cell
  useCell.setState({
    name: cell.name,
    items: cell.items,
    place: { x: robot.x, y: robot.y, turn: robot.turn },
    task: cell.task ?? null,
    job: cell.job ?? { moves: [] },
    route: cell.route,
    line: cell.line,
    cost: cell.cost,
    teachTab: firstTab(cell),
    teachOpen: hasTask(cell),
    doer: humanoidOf(cell.items) ? (cell.job?.moves.at(-1)?.by ?? 'humanoid') : 'arm',
  })
  useStudio.setState({ robotId: robot.model })
  useStudio.getState().setArm(robot.joints, robot.gripper, robot.closed, robot.hand)
}
/** Starts the history from what is on screen now. */
/** Shows another cell for a while. The function it returns brings back what was open, as if nothing had happened. */
export function borrowCell(cell: Cell): () => void {
  useCell.getState().commit()
  const mine = capture()
  const { selected, view, fitOpen, teachOpen, teachTab, point, task } = useCell.getState()
  borrowed = true
  restore(cell)
  useCell.setState({ selected: null, view: '3d', fitOpen: false, picking: null, toast: null, teachOpen: hasTask(cell), teachTab: firstTab(cell) })
  return () => {
    restore(mine)
    useCell.setState({ selected, view, fitOpen, teachOpen, teachTab, point, task, picking: null })
    borrowed = false
  }
}

export function startHistory() {
  committed = capture()
  useCell.setState({ past: [], future: [] })
}

/**
 * Turns whatever the user does into undo steps: a step ends when nothing has changed for a
 * moment and no button is held.
 */
export function watchHistory(): () => void {
  let timer = 0
  let held = false
  const later = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => !held && useCell.getState().commit(), 350)
  }
  const down = () => {
    held = true
  }
  const up = () => {
    held = false
    later()
  }
  const stop = [useCell.subscribe(later), useStudio.subscribe(later)]
  const leave = () => useCell.getState().commit()
  window.addEventListener('pointerdown', down, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  window.addEventListener('pagehide', leave)
  return () => {
    clearTimeout(timer)
    stop.forEach((s) => s())
    window.removeEventListener('pointerdown', down, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
    window.removeEventListener('pagehide', leave)
  }
}

export interface Problems {
  overlaps: [string, string][]
  arm: ArmHits
  /** Every item (and ROBOT for the stand) that has something to do with a problem. */
  bad: Set<string>
  /** Links of the arm that touch something; the gripper is one past the last link. */
  links: Set<number>
}

let last: { from: unknown[]; found: Problems } | null = null
/** What is wrong right now. Computed once per change, however many places ask. */
export function problems(): Problems {
  const { items, place } = useCell.getState()
  const { robotId, gripper, hand, closed, goal } = useStudio.getState()
  const from = [items, place, robotId, gripper, closed, goal, hand]
  if (last && from.every((v, i) => v === last!.from[i])) return last.found
  const pairs = overlaps(items, place)
  const arm = armHits({ model: robotId, gripper, hand, closed, joints: goal }, place, items)
  const found = {
    overlaps: pairs,
    arm,
    bad: new Set([...pairs.flat(), ...arm.items.map((i) => i.id), ...(arm.stand.length ? [ROBOT] : [])]),
    links: new Set([...arm.self.flat(), ...arm.floor, ...arm.stand, ...arm.items.flatMap((i) => i.links)]),
  }
  last = { from, found }
  return found
}
/** Re-renders the caller when the cell or the arm changes. */
export function useProblems(): Problems {
  useCell((s) => s.items)
  useCell((s) => s.place)
  useStudio((s) => s.goal)
  useStudio((s) => s.closed)
  useStudio((s) => s.gripper)
  useStudio((s) => s.hand)
  return problems()
}
export const nameOf = (id: string) => nameIn(useCell.getState().items, id)
