import { useEffect, useState } from 'react'
import type { Group } from 'three'
import { loadRobot, loadedRobot } from '../robots/load.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { ModelId } from '../robots/models.ts'

/** A converted 3D model, or undefined while it is on its way. */
export function useModel(id: ModelId | HumanoidId | null): Group | undefined {
  const [, redraw] = useState(0)
  const model = id ? loadedRobot(id) : undefined
  useEffect(() => {
    if (!id || model) return
    let live = true
    loadRobot(id).then(
      () => live && redraw((n) => n + 1),
      () => undefined, // the plain stand-in stays on screen
    )
    return () => {
      live = false
    }
  }, [id, model])
  return model
}
