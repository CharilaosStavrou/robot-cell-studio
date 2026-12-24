import { create } from 'zustand'
import { lowestPoint, toolPose } from '../kinematics/fk.ts'
import type { Pose } from '../kinematics/fk.ts'
import { jointsAtLimit, solveTarget } from '../kinematics/ik.ts'
import type { ReachStatus } from '../kinematics/ik.ts'
import { aimDown, clamp } from '../kinematics/math.ts'
import type { Quat, Vec3 } from '../kinematics/math.ts'
import { loadRobot } from '../robots/load.ts'
import { models, robotIds } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import type { QualityChoice, QualityLevel } from './quality.ts'

/** Height of the steel stand the robot is bolted to, in metres. */
export const STAND_HEIGHT = 0.5

export type Dialog = null | 'gallery' | 'credits'

interface Studio {
  robotId: RobotId
  /** Robot being downloaded; the current one stays on screen until it is ready. */
  loading: { id: RobotId; progress: number } | null
  loadError: RobotId | null
  /** True once the first robot is on screen. */
  started: boolean

  /** Joint angles the arm is moving to, in radians. */
  goal: number[]
  /** Where the tool is asked to be, in the robot base frame. */
  target: Pose
  status: ReachStatus
  gap: number
  tilt: number
  touchesFloor: boolean

  lockAngle: boolean
  gizmo: 'move' | 'rotate'
  showReach: boolean
  dragging: boolean
  /** The hint goes away after the first successful drag. */
  hint: boolean
  activeJoint: number | null
  dialog: Dialog
  viewReset: number

  quality: QualityChoice
  autoLevel: QualityLevel

  selectRobot: (id: RobotId) => Promise<void>
  moveTool: (pos: Vec3, quat?: Quat) => void
  setJoint: (index: number, angle: number) => void
  resetPose: () => void
  /** Puts the target back on the tool after an unreachable request. */
  recall: () => void
  pointDown: () => void
  setLockAngle: (on: boolean) => void
  set: (patch: Partial<Pick<Studio,
    'gizmo' | 'showReach' | 'dragging' | 'activeJoint' | 'dialog' | 'autoLevel' | 'hint'>>) => void
  setQuality: (q: QualityChoice) => void
  resetView: () => void
}

const poseState = (id: RobotId, goal: number[]) => ({
  goal,
  target: toolPose(models[id], goal),
  status: 'ok' as ReachStatus,
  gap: 0,
  tilt: 0,
  touchesFloor: lowestPoint(models[id], goal) < -STAND_HEIGHT,
})

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
const asRobot = (v: string | null) => (robotIds.includes(v as RobotId) ? (v as RobotId) : null)
const asQuality = (v: string | null) =>
  ['auto', 'low', 'medium', 'high'].includes(v ?? '') ? (v as QualityChoice) : null

const QUALITY_KEY = 'rcs-quality'
const storedQuality = () => {
  try {
    return localStorage.getItem(QUALITY_KEY)
  } catch {
    return null // storage can be blocked
  }
}
const firstRobot = asRobot(params.get('robot')) ?? 'ur5e'

export const useStudio = create<Studio>((set, get) => ({
  robotId: firstRobot,
  loading: null,
  loadError: null,
  started: false,
  ...poseState(firstRobot, models[firstRobot].ready),

  lockAngle: false,
  gizmo: 'move',
  showReach: false,
  dragging: false,
  hint: true,
  activeJoint: null,
  dialog: null,
  viewReset: 0,

  quality: asQuality(params.get('quality')) ?? asQuality(storedQuality()) ?? 'auto',
  autoLevel: 'medium',

  async selectRobot(id) {
    set({ loading: { id, progress: 0 }, loadError: null })
    const wanted = () => get().loading?.id === id
    try {
      await loadRobot(id, (progress) => wanted() && set({ loading: { id, progress } }))
      if (!wanted()) return // another robot was picked meanwhile
      set({ robotId: id, loading: null, started: true, activeJoint: null, ...poseState(id, models[id].ready) })
    } catch {
      if (wanted()) set({ loading: null, loadError: id })
    }
  },

  moveTool(pos, quat) {
    const { robotId, goal, target, lockAngle } = get()
    const model = models[robotId]
    const next = {
      pos: [pos[0], pos[1], Math.max(pos[2], -STAND_HEIGHT)] as Vec3,
      quat: quat ?? target.quat,
    }
    const r = solveTarget(model, goal, next, lockAngle)
    set({
      target: next,
      goal: r.q,
      status: r.status,
      gap: r.gap,
      tilt: r.tilt,
      touchesFloor: lowestPoint(model, r.q) < -STAND_HEIGHT,
    })
  },

  setJoint(index, angle) {
    const { robotId, goal } = get()
    const { min, max } = models[robotId].joints[index]
    set(poseState(robotId, goal.map((v, i) => (i === index ? clamp(angle, min, max) : v))))
  },

  resetPose: () => set(poseState(get().robotId, models[get().robotId].ready)),
  recall: () => set(poseState(get().robotId, get().goal)),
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
    try {
      localStorage.setItem(QUALITY_KEY, quality)
    } catch {
      // Not saved, but the choice still applies to this visit.
    }
  },
  resetView: () => set({ viewReset: get().viewReset + 1 }),
}))

export const useLevel = (): QualityLevel =>
  useStudio((s) => (s.quality === 'auto' ? s.autoLevel : s.quality))

export const limitedJoints = (s: Pick<Studio, 'robotId' | 'goal'>) => jointsAtLimit(models[s.robotId], s.goal)
