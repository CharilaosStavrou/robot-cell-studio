import { useFrameRate } from '../scene/FrameRate.tsx'
import { usePlan } from '../scene/plan.ts'
import { useLevel, useStudio } from '../state/store.ts'

export default function FpsBadge() {
  const show = useStudio((s) => s.showFps)
  const { fps, slowest, pixels } = useFrameRate()
  const flat = usePlan((s) => s.shown)
  const level = useLevel()
  if (!show) return null
  return (
    <p className="fps">
      {flat ? (
        'Frame rate is measured in 3D'
      ) : fps === 0 ? (
        'Measuring'
      ) : (
        <>
          <strong>{fps} fps</strong> slowest frame {slowest} ms, {level}, {pixels}
        </>
      )}
    </p>
  )
}
