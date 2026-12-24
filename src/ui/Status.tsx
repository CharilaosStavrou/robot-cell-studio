import { distance, toDeg } from '../kinematics/math.ts'
import { catalog } from '../robots/catalog.ts'
import { models } from '../robots/models.ts'
import { useStudio } from '../state/store.ts'

const mm = (m: number) => `${Math.max(1, Math.round(m * 1000))} mm`

/** Tells the user, in plain words, what the arm can or cannot do right now. */
export function Status() {
  return (
    <div className="status" role="status" aria-live="polite">
      <Message />
    </div>
  )
}

function Message() {
  const s = useStudio()
  if (!s.started) return null
  const name = catalog[s.robotId].name
  if (s.status === 'out-of-reach') {
    const { center, radius } = models[s.robotId].reach
    const beyond = distance(s.target.pos, center) - radius
    return (
      <div className="note note-bad">
        <div>
          <strong>Out of reach</strong>
          <p>
            {beyond > 0
              ? `This point is ${mm(beyond)} farther than the ${name} can stretch.`
              : `No joint position gets the ${name} here. The closest it comes is ${mm(s.gap)} away.`}
          </p>
        </div>
        <button className="button" onClick={s.recall}>
          Bring it back
        </button>
      </div>
    )
  }
  if (s.status === 'angle-locked') {
    return (
      <div className="note note-bad">
        <div>
          <strong>Needs a different tool angle</strong>
          <p>The {name} can reach this point only if the tool may tilt.</p>
        </div>
        <button className="button" onClick={() => s.setLockAngle(false)}>
          Unlock angle
        </button>
      </div>
    )
  }
  if (s.touchesFloor) {
    return (
      <div className="note note-warn">
        <div>
          <strong>The arm touches the floor</strong>
          <p>Raise the tool or change a joint.</p>
        </div>
        <button className="button" onClick={s.resetPose}>
          Reset pose
        </button>
      </div>
    )
  }
  if (s.status === 'tilted' && toDeg(s.tilt) >= 1) {
    return <div className="note note-quiet">Tool tilted {Math.round(toDeg(s.tilt))}° to reach this point</div>
  }
  if (s.showReach) {
    return (
      <div className="note note-quiet">
        The bubble shows how far the flange can get: {mm(models[s.robotId].reach.radius)} from the shoulder. Datasheets may
        measure reach to another point.
      </div>
    )
  }
  if (s.hint) return <div className="note note-quiet">Drag the blue ball. The arm follows.</div>
  return null
}
