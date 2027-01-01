import { create } from 'zustand'
import { toolPose } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { jointsAtLimit, solvePostures, solveTarget } from '../kinematics/ik.ts'
import type { ReachStatus } from '../kinematics/ik.ts'
import { aimDown, clamp } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import { STAND_HEIGHT } from '../cell/check.ts'
import type { Swing } from '../cell/swing.ts'
import { loadRobot, loadedRobot } from '../robots/load.ts'
import { armModel, models, robotIds } from '../robots/models.ts'
import type { Hand, RobotId } from '../robots/models.ts'
import type { QualityChoice, QualityLevel } from './quality.ts'

export { STAND_HEIGHT }

export type Dialog = null | 'start' | 'gallery' | 'credits' | 'cells' | 'perf' | 'tour' | 'share' | 'shared' | 'compare'

export type Look = 'home' | 'front' | 'side' | 'top'
export type Theme = 'light' | 'dark'

/** A change of posture. The arm never jumps into one: it stops, says so, and then moves there. */
export type Change = {
  /** The postures that get the tool to the target, the closest first. */
  options: number[][]
  /** What the target will count as once the arm is there. */
  then: { status: ReachStatus; tilt: number }
} & (
  | { phase: 'waiting' }
  /** `time` is how long it has been moving, in seconds. */
  | { phase: 'moving'; swing: Swing; time: number }
  /** There is no free way there; `why` names what is in it. */
  | { phase: 'blocked'; why: string }
)

interface Studio {
  robotId: RobotId
  /** Robot being downloaded; the current one stays on screen until it is ready. */
  loading: { id: RobotId; progress: number } | null
  loadError: RobotId | null
  /** True once the first robot is on screen. */
  started: boolean
  /** True while the browser has taken the graphics card away. */
  lost: boolean

  /** Joint angles the arm is moving to, in radians. */
  goal: number[]
  /** Where the tool is asked to be, in the robot base frame. */
  target: Pose
  status: ReachStatus
  gap: number
  tilt: number
  /** Set while the target can only be reached in another posture. See state/swing.ts. */
  change: Change | null
  /** True when the last move ended in another posture. */
  postureChanged: boolean

  /** Is the gripper on the arm, and are its fingers closed? */
  gripper: boolean
  /** Which gripper, when it is not the 2F-85. */
  hand: Hand | undefined
  closed: boolean

  lockAngle: boolean
  gizmo: 'move' | 'rotate'
  showReach: boolean
  dragging: boolean
  /** The hint goes away after the first successful drag. */
  hint: boolean
  activeJoint: number | null
  dialog: Dialog
  viewReset: number
  /** Where the camera looks from after the next reset. */
  look: Look
  /** The camera goes slowly round the cell and the controls are hidden, for a recording. */
  orbit: boolean
  /** A ready-made cell plays behind the start screen, in place of the open one. */
  showcase: boolean
  theme: Theme

  quality: QualityChoice
  autoLevel: QualityLevel
  /** Auto makes the picture smaller than the screen when even the lowest level is slow. 1 is full size. */
  sharpness: number
  showFps: boolean

  /** Loads a robot and shows it, in its start pose unless one is given. */
  selectRobot: (id: RobotId, joints?: number[]) => Promise<void>
  /** Sets the arm exactly, as undo and opening a cell need it. */
  setArm: (joints: number[], gripper: boolean, closed: boolean, hand: Hand | undefined) => void
  /** Puts a gripper on or takes it off. Null is the 2F-85. Without a word about it, the one from before. */
  setGripper: (on: boolean, hand?: Hand | null) => void
  setClosed: (on: boolean) => void
  moveTool: (pos: Vec3, quat?: Quat) => void
  setJoint: (index: number, angle: number) => void
  resetPose: () => void
  /** Puts the target back on the tool after an unreachable request. */
  recall: () => void
  pointDown: () => void
  setLockAngle: (on: boolean) => void
  set: (patch: Partial<Pick<Studio,
    'orbit' | 'lost' | 'showcase' | 'gizmo' | 'showReach' | 'dragging' | 'activeJoint' | 'dialog' | 'autoLevel' | 'sharpness' | 'hint'
  >>) => void
  /** Finds another posture that holds the tool angle, when there is one. */
  straighten: () => boolean
  setQuality: (q: QualityChoice) => void
  setShowFps: (on: boolean) => void
  resetView: (look?: Look) => void
  setTheme: (theme: Theme) => void
}

const poseState = (id: RobotId, gripper: boolean, goal: number[], hand: Hand | undefined) => ({
  goal,
  target: toolPose(armModel(id, gripper, hand), goal),
  status: 'ok' as ReachStatus,
  gap: 0,
  tilt: 0,
  change: null,
  postureChanged: false,
})

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
const asRobot = (v: string | null) => (robotIds.includes(v as RobotId) ? (v as RobotId) : null)
const asQuality = (v: string | null) =>
  ['auto', 'low', 'medium', 'high'].includes(v ?? '') ? (v as QualityChoice) : null

const QUALITY_KEY = 'rcs-quality'
const FPS_KEY = 'rcs-fps'
const stored = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null // storage can be blocked
  }
}
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not saved, but the choice still applies to this visit.
  }
}
const THEME_KEY = 'rcs-theme'
const asTheme = (v: string | null) => (v === 'dark' || v === 'light' ? v : null)
const firstTheme: Theme = asTheme(params.get('studio')) ?? asTheme(stored(THEME_KEY)) ?? 'light'
const paint = (theme: Theme) => {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme
}
paint(firstTheme)
const firstRobot = asRobot(params.get('robot')) ?? 'ur5e'

export const useStudio = create<Studio>((set, get) => ({
  robotId: firstRobot,
  loading: null,
  loadError: null,
  started: false,
  lost: false,
  gripper: true,
  hand: undefined,
  closed: false,
  ...poseState(firstRobot, true, models[firstRobot].ready, undefined),

  lockAngle: false,
  gizmo: 'move',
  showReach: false,
  dragging: false,
  hint: true,
  activeJoint: null,
  dialog: null,
  viewReset: 0,
  look: 'home',
  orbit: false,
  showcase: false,
  theme: firstTheme,

  quality: asQuality(params.get('quality')) ?? asQuality(stored(QUALITY_KEY)) ?? 'auto',
  autoLevel: 'medium',
  sharpness: 1,
  showFps: stored(FPS_KEY) === '1',

  async selectRobot(id, joints = models[id].ready) {
    const show = () =>
      set({ robotId: id, loading: null, started: true, activeJoint: null, ...poseState(id, get().gripper, joints, get().hand) })
    if (loadedRobot(id)) {
      set({ loadError: null })
      return show()
    }
    set({ loading: { id, progress: 0 }, loadError: null })
    const wanted = () => get().loading?.id === id
    try {
      await loadRobot(id, (progress) => wanted() && set({ loading: { id, progress } }))
      if (!wanted()) return // another robot was picked meanwhile
      show()
    } catch {
      if (wanted()) set({ loading: null, loadError: id })
    }
  },

  setArm: (joints, gripper, closed, hand) => set({ gripper, closed, hand, ...poseState(get().robotId, gripper, joints, hand) }),
  setGripper(gripper, to) {
    const hand = to === undefined ? get().hand : (to ?? undefined)
    set({ gripper, hand, closed: get().closed && !hand, ...poseState(get().robotId, gripper, get().goal, hand) })
  },
  setClosed: (closed) => set({ closed }),

  moveTool(pos, quat) {
    const { robotId, gripper, hand, goal, target, lockAngle } = get()
    const model = armModel(robotId, gripper, hand)
    const next = {
      pos: [pos[0], pos[1], Math.max(pos[2], -STAND_HEIGHT)] as Vec3,
      quat: quat ?? target.quat,
    }
    const r = solveTarget(model, goal, next, lockAngle)
    if (r.postureChanged) {
      // The arm stays where it is until the way to the new posture has been checked.
      const then = { status: r.status, tilt: r.tilt }
      set({ target: next, status: 'ok', gap: 0, tilt: 0, postureChanged: false, change: { phase: 'waiting', options: r.options, then } })
      return
    }
    set({ target: next, goal: r.q, status: r.status, gap: r.gap, tilt: r.tilt, change: null, postureChanged: false })
  },

  setJoint(index, angle) {
    const { robotId, gripper, hand, goal } = get()
    const { min, max } = models[robotId].joints[index]
    set(poseState(robotId, gripper, goal.map((v, i) => (i === index ? clamp(angle, min, max) : v)), hand))
  },

  resetPose: () => set(poseState(get().robotId, get().gripper, models[get().robotId].ready, get().hand)),
  recall: () => set(poseState(get().robotId, get().gripper, get().goal, get().hand)),
  pointDown: () => {
    const { target, moveTool } = get()
    moveTool(target.pos, aimDown(target.quat))
  },
  setLockAngle: (lockAngle) => {
    set({ lockAngle })
    get().moveTool(get().target.pos)
  },
  set: (patch) => set(patch),
  setQuality: (quality) => {
    set({ quality })
    store(QUALITY_KEY, quality)
  },
  setShowFps: (showFps) => {
    set({ showFps })
    store(FPS_KEY, showFps ? '1' : '0')
  },
  straighten() {
    const { robotId, gripper, hand, goal, target } = get()
    const options = solvePostures(armModel(robotId, gripper, hand), goal, target)
    if (options.length) set({ change: { phase: 'waiting', options, then: { status: 'ok', tilt: 0 } } })
    return options.length > 0
  },
  resetView: (look = 'home') => set({ viewReset: get().viewReset + 1, look }),
  setTheme(theme) {
    store(THEME_KEY, theme)
    paint(theme)
    set({ theme })
  },
}))

export const useLevel = (): QualityLevel =>
  useStudio((s) => (s.quality === 'auto' ? s.autoLevel : s.quality))

export const limitedJoints = (s: Pick<Studio, 'robotId' | 'goal'>) => jointsAtLimit(models[s.robotId], s.goal)
