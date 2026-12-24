/**
 * The pose on screen. It eases toward the goal in the store, and lives outside React
 * because it changes on every frame.
 */
export const motion = {
  q: [] as number[],
  /** Angle of the gripper driver on screen. */
  grip: 0,
  /** Set by anything that will need another frame; read by the frame watch. */
  active: false,
}

export const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

const EASE = 13
const MAX_SPEED = 4.5 // rad/s

/** Moves the shown pose one frame closer to the goal. Returns false once it has arrived. */
export function stepPose(q: number[], goal: readonly number[], dt: number): boolean {
  let moving = false
  for (let i = 0; i < goal.length; i++) {
    const d = goal[i] - q[i]
    if (Math.abs(d) < 1e-4) {
      q[i] = goal[i]
      continue
    }
    const limit = MAX_SPEED * dt
    q[i] += Math.max(-limit, Math.min(limit, d * (1 - Math.exp(-EASE * dt))))
    moving = true
  }
  return moving
}
