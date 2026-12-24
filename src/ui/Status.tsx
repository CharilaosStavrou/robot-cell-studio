import type { ReactNode } from 'react'
import { ROBOT } from '../cell/check.ts'
import { distance, toDeg } from '../kinematics/math.ts'
import { catalog } from '../robots/catalog.ts'
import { armModel, models } from '../robots/models.ts'
import type { RobotId } from '../robots/models.ts'
import { nameOf, useCell, useProblems } from '../state/cell.ts'
import type { Problems } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'

const mm = (m: number) => `${Math.max(1, Math.round(m * 1000))} mm`
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Tells the user, in plain words, what is wrong or worth knowing right now. */
export function Status() {
  return (
    <div className="status" role="status" aria-live="polite">
      <Toast />
      <ArmMessage />
      <ProblemNotes />
    </div>
  )
}

function Note({ kind, title, children, action, onAction }: {
  kind: 'bad' | 'warn'
  title: string
  children: ReactNode
  action?: string
  onAction?: () => void
}) {
  return (
    <div className={`note note-${kind}`}>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
      {action && (
        <button className="button" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  )
}

function Toast() {
  const toast = useCell((s) => s.toast)
  const set = useCell((s) => s.set)
  const open = useStudio((s) => s.dialog === 'cells') // that dialog shows errors itself
  if (!toast || (toast.bad && open)) return null
  if (!toast.bad) {
    return (
      <div key={toast.n} className="note note-quiet note-passing" onAnimationEnd={(e) => e.animationName === 'pass' && set({ toast: null })}>
        {toast.text}
      </div>
    )
  }
  return (
    <Note key={toast.n} kind="bad" title="That did not work" action="Close" onAction={() => set({ toast: null })}>
      {toast.text}
    </Note>
  )
}

/** What a link is called, the gripper included. */
export function linkName(robot: RobotId, link: number): string {
  const { links } = models[robot]
  if (link >= links.length) return 'gripper'
  for (let i = link; i >= 0; i = links[i].parent) {
    const { joint } = links[i]
    if (joint !== null) return catalog[robot].parts[joint]
  }
  return 'base'
}

/** One sentence for each thing the arm runs into. */
export function armSentences(robot: RobotId, { arm }: Pick<Problems, 'arm'>): string[] {
  const part = (links: number[]) => upper(`the ${linkName(robot, links.at(-1)!)}`)
  const out = arm.items.map(({ id, links }) => `${part(links)} runs into ${nameOf(id)}.`)
  if (arm.stand.length) out.push(`${part(arm.stand)} runs into the robot stand.`)
  if (arm.floor.length) out.push(`${part(arm.floor)} goes through the floor.`)
  for (const [a, b] of arm.self.slice(0, 1)) {
    out.push(`The arm passes through itself: the ${linkName(robot, b)} and the ${linkName(robot, a)}.`)
  }
  return out
}

const andMore = (n: number) => (n > 0 ? ` And ${n} more.` : '')

function ProblemNotes() {
  const found = useProblems()
  const robotId = useStudio((s) => s.robotId)
  const started = useStudio((s) => s.started)
  const resetPose = useStudio((s) => s.resetPose)
  const moving = useCell((s) => s.moving)
  const set = useCell((s) => s.set)
  if (!started) return null
  const sentences = armSentences(robotId, found)
  // The pair that is being moved matters most.
  const pairs = [...found.overlaps].sort((a, b) => Number(b.includes(moving ?? '')) - Number(a.includes(moving ?? '')))
  return (
    <>
      {pairs.length > 0 && (
        <Note
          kind="bad"
          title="Objects overlap"
          action={moving ? undefined : 'Select it'}
          onAction={() => set({ selected: pairs[0][1] })}
        >
          {pairs[0][0] === ROBOT
            ? `${nameOf(pairs[0][1])} stands inside the robot stand.`
            : `${nameOf(pairs[0][0])} and ${nameOf(pairs[0][1])} are in the same place.`}
          {andMore(pairs.length - 1)}
        </Note>
      )}
      {sentences.length > 0 && (
        <Note kind="bad" title="The arm collides" action={moving ? undefined : 'Reset pose'} onAction={resetPose}>
          {sentences[0]}
          {andMore(sentences.length - 1)}
        </Note>
      )}
    </>
  )
}

function ArmMessage() {
  const s = useStudio()
  const flat = useCell((c) => c.view === '2d')
  const say = useCell((c) => c.say)
  const quiet = useCell((c) => c.moving !== null)
  const trouble = useProblems().bad.size > 0
  if (!s.started) return null
  const name = catalog[s.robotId].name
  if (s.status === 'out-of-reach') {
    const { center, radius } = armModel(s.robotId, s.gripper).reach
    const beyond = distance(s.target.pos, center) - radius
    return (
      <Note kind="bad" title="Out of reach" action="Bring it back" onAction={s.recall}>
        {beyond > 0
          ? `This point is ${mm(beyond)} farther than the ${name} can stretch.`
          : `No joint position gets the ${name} here. The closest it comes is ${mm(s.gap)} away.`}
      </Note>
    )
  }
  if (s.status === 'angle-locked') {
    return (
      <Note kind="bad" title="Needs a different tool angle" action="Unlock angle" onAction={() => s.setLockAngle(false)}>
        The {name} can reach this point only if the tool may tilt.
      </Note>
    )
  }
  if (quiet) return null
  if (s.status === 'tilted' && toDeg(s.tilt) >= 1) {
    const text = `Tool tilted ${Math.round(toDeg(s.tilt))}° to reach this point`
    if (s.dragging || toDeg(s.tilt) < 5) return <div className="note note-quiet">{text}</div>
    return (
      <div className="note note-small-action">
        <span>{text}</span>
        <button className="link" onClick={() => s.straighten() || say('No posture holds the tool angle at this point.')}>
          Try another posture
        </button>
      </div>
    )
  }
  if (s.postureChanged) {
    return <div className="note note-quiet">The arm changed its posture: there was no way on in the old one</div>
  }
  if (s.showReach && !flat) {
    return (
      <div className="note note-quiet">
        The bubble shows how far {s.gripper ? 'the point between the fingers' : 'the flange'} can get:{' '}
        {mm(armModel(s.robotId, s.gripper).reach.radius)} from the shoulder. Datasheets measure reach to another point.
      </div>
    )
  }
  if (s.hint && !flat && !trouble) return <div className="note note-quiet">Drag the blue ball. The arm follows.</div>
  return null
}
