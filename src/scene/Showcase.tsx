/** Machine tending at work, behind the start screen. The cell of the user is not touched. */
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { examples } from '../cell/examples.ts'
import { lineFrame, timingOf } from '../cell/lineFrame.ts'
import { simulate } from '../cell/production.ts'
import type { Kit } from '../cell/acts.ts'
import { loadRobot } from '../robots/load.ts'
import { useStudio } from '../state/store.ts'
import { storedExample } from '../state/stored.ts'
import { CellView } from './CellView.tsx'
import { bounds } from './plan.ts'
import { motion, reducedMotion } from './motion.ts'

const { id, cell } = examples.find((e) => e.id === 'tending')!
/** The floor it takes, for the shadows. */
export const SHOWN = bounds(cell.items, cell.robot, 0.5)
/** Half an hour is enough: nobody looks at the start screen for longer, and then it begins again. */
const LENGTH = 1800
/** The run begins where the first parts have just come. */
const FROM = 66
/** True once this computer has proved too slow for a moving background. The picture then stands still. */
export const frozen = { now: false }

export function Showcase() {
  const [kit, setKit] = useState<Kit | null>(null)
  useEffect(() => {
    let live = true
    // All of it at once, so that nothing pops in one by one.
    void Promise.all([storedExample(id), loadRobot(cell.robot.model), loadRobot('gripper2f85')]).then(
      ([s]) => {
        if (!live || !s.line) return
        setKit(s.line.kit)
        useStudio.getState().set({ showcase: true })
      },
      () => undefined, // without it, the open cell stays in view
    )
    return () => {
      live = false
      useStudio.getState().set({ showcase: false })
    }
  }, [])
  return kit && <Run kit={kit} />
}

function Run({ kit }: { kit: Kit }) {
  const run = useMemo(() => simulate(timingOf(kit), LENGTH), [kit])
  const time = useRef(FROM)
  const slow = useRef({ frames: 0, seconds: 0 })
  const now = useRef(lineFrame(kit, run, cell.line!, FROM))
  useFrame((_, dt) => {
    if (reducedMotion() || frozen.now) return
    // The first frames are slow everywhere, because the graphics card gets its programs then.
    const s = slow.current
    if (++s.frames > 6) s.seconds += dt
    if (s.frames === 16 && s.seconds > 1.2) frozen.now = true
    time.current = (time.current + Math.min(dt, 0.1)) % LENGTH
    now.current = lineFrame(kit, run, cell.line!, time.current)
    motion.active = true
  }, -3)
  return <CellView cell={cell} kit={kit} frame={() => now.current} time={() => time.current} />
}
