import { Component, useEffect } from 'react'
import type { ReactNode } from 'react'
import { fitPlan, usePlan } from '../scene/plan.ts'
import { armModel } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'

/** Shows a sentence instead of an empty page when something goes wrong while drawing. */
export class Catch extends Component<{ children: ReactNode; instead: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  override render() {
    return this.state.failed ? this.props.instead : this.props.children
  }
}

export function Broken() {
  return (
    <div className="broken" role="alert">
      <h1>Something went wrong</h1>
      <p>Your cell is saved in this browser. Load the page again to go on where you were.</p>
      <button className="button button-main" onClick={() => location.reload()}>
        Load again
      </button>
    </div>
  )
}

export function has3d(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return gl !== null
  } catch {
    return false
  }
}

/** Without 3D graphics, the plan still works. */
export function No3d() {
  useEffect(() => {
    const show = () => {
      const { items, place, route, view } = useCell.getState()
      if (view !== '2d') return useCell.setState({ view: '2d' })
      const { robotId, gripper, hand } = useStudio.getState()
      fitPlan(innerWidth, document.querySelector('.stage')?.clientHeight ?? innerHeight, items, place, armModel(robotId, gripper, hand).reach.radius, route?.points ?? [])
      usePlan.setState({ shown: true })
    }
    useCell.setState({ view: '2d' })
    show()
    const stops = [useCell.subscribe((s) => s.view !== '2d' && show()), useStudio.subscribe((s, o) => s.viewReset !== o.viewReset && show())]
    return () => stops.forEach((s) => s())
  }, [])
  return (
    <div className="no3d note note-warn" role="alert">
      <p>
        <strong>3D is not available here.</strong> This browser or graphics card does not offer WebGL 2, so you see the plan. Another browser may help.
      </p>
    </div>
  )
}

/** The 3D view has stopped, but the app and the plan still run. */
export function Stopped() {
  if (!useStudio((s) => s.lost)) return null
  return (
    <div className="no3d note note-warn" role="alert">
      <p>
        <strong>The 3D view has stopped.</strong> The browser took the graphics card away. If it does not come back by itself, load the page again. Your cell is saved.
      </p>
      <button className="link" onClick={() => location.reload()}>
        Load again
      </button>
    </div>
  )
}
