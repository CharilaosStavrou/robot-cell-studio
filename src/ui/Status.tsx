import type { ReactNode } from 'react'
import { ROBOT } from '../cell/check.ts'
import { distance, toDeg } from '../kinematics/math.ts'
import { swingSeconds } from '../cell/swing.ts'
import { armPhrases, upper } from '../cell/words.ts'
import { catalog } from '../robots/catalog.ts'
import { armModel } from '../robots/models.ts'
import { nameOf, useCell, useProblems } from '../state/cell.ts'
import { usePlay } from '../state/play.ts'
import { useStudio } from '../state/store.ts'
import type { Change } from '../state/store.ts'
import { stopSwing } from '../state/swing.ts'

const mm = (m: number) => `${Math.max(1, Math.round(m * 1000))} mm`

/** Tells the user, in plain words, what is wrong or worth knowing right now. */
export function Status() {
  // While the task plays, notes about the cell at rest would only confuse.
  const playing = usePlay((s) => s.mode !== 'off')
  return (
    <div className="status" role="status" aria-live="polite">
      <Toast />
      <PickPrompt />
      {!playing && <ArmMessage />}
      {!playing && <ProblemNotes />}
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

/** Says what the next click does while a panel waits for it. */
function PickPrompt() {
  const picking = useCell((s) => s.picking)
  const set = useCell((s) => s.set)
  if (!picking) return null
  return (
    <div className="note note-small-action note-pick">
      <span>{picking === 'path' ? 'Click on the floor to add points' : picking === 'part' || picking === 'job-part' ? 'Click the box to pick up' : 'Click where the part should go'}</span>
      <button className="link" onClick={() => set({ picking: null, draft: null })}>
        {picking === 'path' ? 'Finish' : 'Cancel'}
      </button>
    </div>
  )
}

/** The arm never jumps into another posture. This says what it does instead. */
function ChangeMessage({ change }: { change: Change }) {
  const { recall, target } = useStudio.getState()
  if (change.phase === 'waiting') {
    return (
      <Note kind="warn" title="The arm stopped">
        It can only go on in another posture. Let go, and it moves there slowly. Or drag back.
      </Note>
    )
  }
  if (change.phase === 'blocked') {
    return (
      <Note kind="bad" title="The arm stays here" action="Bring it back" onAction={recall} key={target.pos.join()}>
        This point needs another posture, but on the way there {change.why}.
      </Note>
    )
  }
  const all = swingSeconds(change.swing)
  return (
    <div className="note note-warn note-moving">
      <div>
        <strong>Changing posture</strong>
        <p>There was no way on in the old one. The way is free and takes {all.toFixed(1)} s at half the datasheet joint speed.</p>
        <div className="progress">
          <span style={{ transform: `scaleX(${change.time / all})` }} />
        </div>
      </div>
      <button className="button" onClick={stopSwing}>
        Stop
      </button>
    </div>
  )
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
  const sentences = armPhrases(robotId, found.arm, useCell.getState().items).map((p) => `${upper(p)}.`)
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
  const busy = useCell((c) => c.fitOpen || c.teachOpen || c.selected !== null)
  if (!s.started) return null
  if (s.change) return <ChangeMessage change={s.change} />
  const name = catalog[s.robotId].name
  if (s.status === 'out-of-reach') {
    const { center, radius } = armModel(s.robotId, s.gripper, s.hand).reach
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
        The bubble shows how far {!s.gripper ? 'the flange' : s.hand ? 'the middle of the cups' : 'the point between the fingers'} can get:{' '}
        {mm(armModel(s.robotId, s.gripper, s.hand).reach.radius)} from the shoulder. Datasheets measure reach to another point.
      </div>
    )
  }
  if (s.hint && !flat && !trouble && !busy) return <div className="note note-quiet">Drag the blue ball. The arm follows.</div>
  return null
}
