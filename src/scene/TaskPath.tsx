import { Line } from '@react-three/drei'
import { useMemo } from 'react'
import type { Vec3 } from '../kinematics/math.ts'
import { useCell } from '../state/cell.ts'
import { shownFrame, usePlay } from '../state/play.ts'
import { GUIDE_LAYER, colors } from './theme.ts'

const world = ([x, y, z]: Vec3): Vec3 => [x, z, -y]
const flat = { layers: GUIDE_LAYER, transparent: true, toneMapped: false, depthWrite: false } as const

/** The way of the point between the fingers: all of it as a thin line, the current step on top. */
export function TaskPath() {
  const plan = usePlay((s) => (s.outdated ? null : s.plan))
  const open = useCell((s) => s.teachOpen && s.teachTab !== 'line')
  const step = usePlay((s) => shownFrame(s)?.step ?? null)
  const all = useMemo(() => plan?.steps.flatMap((s) => s.path.map(world)) ?? [], [plan])
  const now = useMemo(() => (step === null ? [] : (plan?.steps[step]?.path.map(world) ?? [])), [plan, step])
  if (!plan || !open || all.length < 2) return null
  return (
    <>
      <Line points={all} color={colors.path} lineWidth={1.5} depthTest={false} renderOrder={8} {...flat} opacity={step === null ? 0.85 : 0.5} />
      {now.length > 1 && <Line key={String(step)} points={now} color={colors.accent} lineWidth={4} depthTest={false} renderOrder={9} {...flat} />}
    </>
  )
}
