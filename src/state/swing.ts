/**
 * Carries out a change of posture. While the user still holds the handle the arm just waits.
 * Then the way is checked for collisions and the arm moves there at a real joint speed, or
 * stays where it is and says what is in the way.
 */
import { planSwing, swingAt, swingSeconds } from '../cell/swing.ts'
import { armPhrases } from '../cell/words.ts'
import { useCell } from './cell.ts'
import { useStudio } from './store.ts'

/** What the way was checked against. When any of it changes, it is checked again. */
let checked: unknown[] = []
const surroundings = () => {
  const { items, place } = useCell.getState()
  return [items, place, useStudio.getState().closed]
}

export function startSwing() {
  const { change, robotId, gripper, hand, closed, goal } = useStudio.getState()
  if (!change) return
  const { items, place } = useCell.getState()
  checked = surroundings()
  const plan = planSwing({ model: robotId, gripper, hand, closed, joints: goal }, change.options, place, items)
  const { options, then } = change
  useStudio.setState({
    change: plan.ok
      ? { options, then, phase: 'moving', swing: plan.swing, time: 0 }
      : { options, then, phase: 'blocked', why: armPhrases(robotId, plan.hits, items)[0] },
  })
}

/** Moves the arm on by `dt` seconds. Returns false when there is nothing left to do. */
export function advanceSwing(dt: number): boolean {
  const { change } = useStudio.getState()
  if (change?.phase !== 'moving') return false
  if (surroundings().some((v, i) => v !== checked[i])) {
    // Something was moved meanwhile: stop here and look again.
    startSwing()
    return useStudio.getState().change?.phase === 'moving'
  }
  const time = change.time + dt
  const goal = swingAt(change.swing, time)
  if (time < swingSeconds(change.swing)) {
    useStudio.setState({ goal, change: { ...change, time } })
    return true
  }
  useStudio.setState({ goal, change: null, postureChanged: true, ...change.then })
  return false
}

/** Leaves the arm where it is right now. */
export const stopSwing = () => useStudio.getState().recall()

/** Starts waiting changes as soon as nothing is held, and keeps the arm moving. */
export function watchSwing(): () => void {
  let frame = 0
  let before = 0
  const tick = (now: number) => {
    // A tab in the background gets no frames; the arm then goes on from where it was.
    const more = advanceSwing(Math.min(0.1, (now - before) / 1000))
    before = now
    frame = more ? requestAnimationFrame(tick) : 0
  }
  const look = () => {
    const { change, dragging } = useStudio.getState()
    if (change?.phase === 'waiting' && !dragging) startSwing()
    if (useStudio.getState().change?.phase === 'moving' && !frame) {
      before = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  const stop = useStudio.subscribe(look)
  return () => {
    stop()
    cancelAnimationFrame(frame)
    frame = 0
  }
}
