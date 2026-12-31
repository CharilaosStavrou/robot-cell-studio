import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { toDeg, toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { SUCTION, catalog, gripperSpecs, vacuumSpecs } from '../robots/catalog.ts'
import { models } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { limitedJoints, useStudio } from '../state/store.ts'
import { Specs } from './SpecCard.tsx'
import { Dock } from './Dock.tsx'
import { FitPanel } from './FitPanel.tsx'
import { Inspector } from './Inspector.tsx'
import { NumberField } from './NumberField.tsx'
import { Palette } from './Palette.tsx'

// Not part of the first page: it comes when a task is taught or an example is opened.
const TeachPanel = lazy(() => import('./TeachPanel.tsx').then((m) => ({ default: m.TeachPanel })))

type Tab = 'add' | 'robot' | 'tool' | 'joints'
const tabs: { id: Tab; label: string }[] = [
  { id: 'add', label: 'Add' },
  { id: 'robot', label: 'Robot' },
  { id: 'tool', label: 'Tool' },
  { id: 'joints', label: 'Joints' },
]

/** Side panel on wide screens, tabbed sheet on phones. */
export function ControlPanel() {
  const [tab, setTab] = useState<Tab>('robot')
  const started = useStudio((s) => s.started)
  const selected = useCell((s) => s.selected)
  // The selected object takes over the panel. On a phone, a tab brings the rest back.
  const [covered, setCovered] = useState(false)
  const fitOpen = useCell((s) => s.fitOpen)
  const teachOpen = useCell((s) => s.teachOpen)
  useEffect(() => {
    setCovered(selected !== null)
    if (selected !== null) useCell.getState().set({ fitOpen: false, picking: null })
  }, [selected])
  const teaching = teachOpen && !fitOpen && selected === null
  const shown = fitOpen ? 'fit' : teaching ? 'teach' : covered ? 'item' : tab
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.scrollTo(0, 0)
  }, [shown])
  return (
    <aside ref={panel} className="panel" data-tab={shown} aria-label="Controls" inert={!started}>
      <div className="tabs" role="group" aria-label="Controls to show">
        {tabs.map((t) => (
          <button
            key={t.id}
            aria-pressed={shown === t.id}
            onClick={() => {
              setTab(t.id)
              setCovered(false)
              useCell.getState().set({ fitOpen: false, picking: null })
              useCell.getState().closeTeach()
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {fitOpen ? <FitPanel /> : teaching ? <Suspense><TeachPanel /></Suspense> : <Inspector />}
      <section className="section section-add">
        <Palette />
      </section>
      <RobotSection />
      <ToolSection />
      <JointSection />
    </aside>
  )
}

function RobotSection() {
  const robot = useStudio((s) => catalog[s.robotId])
  return (
    <section className="section section-robot">
      <Dock />
      <Specs robot={robot} />
      <p className="blurb">{robot.blurb}</p>
      <button className="button fit-open" onClick={() => useCell.getState().openFit()}>
        Which robot fits?
      </button>
    </section>
  )
}

function ToolSection() {
  const { gizmo, set, lockAngle, setLockAngle, pointDown, target, moveTool } = useStudio()
  const { gripper, hand, setGripper, closed, setClosed } = useStudio()
  return (
    <section className="section section-tool">
      <div className="section-head">
        <h2>Tool</h2>
        <div className="segmented" role="group" aria-label="What the handle does">
          <button aria-pressed={gizmo === 'move'} onClick={() => set({ gizmo: 'move' })}>
            Move
          </button>
          <button aria-pressed={gizmo === 'rotate'} onClick={() => set({ gizmo: 'rotate' })}>
            Turn
          </button>
        </div>
      </div>
      <div className="fields">
        {(['X', 'Y', 'Z'] as const).map((name, i) => (
          <NumberField
            key={name}
            label={name}
            name={`${name} position of the tool in millimetres`}
            className={`field-${name.toLowerCase()}`}
            value={Math.round(target.pos[i] * 1000)}
            min={-5000}
            max={5000}
            onChange={(v) => {
              const pos = [...useStudio.getState().target.pos] as Vec3
              pos[i] = v / 1000
              moveTool(pos)
            }}
          />
        ))}
      </div>
      <p className="note-small">Millimetres from the centre of the robot base to {!gripper ? 'the flange' : hand ? 'the middle of the cups' : 'the point between the fingers'}.</p>
      <div className="row">
        <label className="switch">
          <input type="checkbox" checked={lockAngle} onChange={(e) => setLockAngle(e.target.checked)} />
          <span>Lock tool angle</span>
        </label>
        <button className="link" onClick={pointDown}>
          Point down
        </button>
      </div>
      <div className="doer">
        <span id="hand">Gripper</span>
        <div className="segmented" role="group" aria-labelledby="hand">
          <button aria-pressed={gripper && !hand} onClick={() => setGripper(true, null)}>
            2F-85
          </button>
          <button aria-pressed={gripper && hand === 'vacuum'} onClick={() => setGripper(true, 'vacuum')}>
            Vacuum
          </button>
          <button aria-pressed={!gripper} onClick={() => setGripper(false)}>
            None
          </button>
        </div>
      </div>
      {gripper && !hand && (
        <div className="row">
          <div className="segmented" role="group" aria-label="Gripper fingers">
            <button aria-pressed={!closed} onClick={() => setClosed(false)}>
              Open
            </button>
            <button aria-pressed={closed} onClick={() => setClosed(true)}>
              Close
            </button>
          </div>
        </div>
      )}
      {gripper && hand && (
        <p className="note-small">
          A generic shape, drawn for this app. Its numbers are those of the{' '}
          <a href={vacuumSpecs.weight.source} target="_blank" rel="noreferrer">
            OnRobot VG10
          </a>
          : carries {vacuumSpecs.payload.value} kg, weighs {vacuumSpecs.weight.value} kg, {vacuumSpecs.size.value.join(' × ')} mm. It takes a part from above, on a flat top. {SUCTION}
        </p>
      )}
      {gripper && !hand && (
        <p className="note-small">
          Robotiq, opens {gripperSpecs.stroke.value} mm, carries {gripperSpecs.payload.value} kg, weighs{' '}
          {gripperSpecs.weight.value} kg.{' '}
          <a href={gripperSpecs.stroke.source} target="_blank" rel="noreferrer">
            Source
          </a>
        </p>
      )}
    </section>
  )
}

function JointSection() {
  const { robotId, goal, setJoint, resetPose, set } = useStudio()
  const model = models[robotId]
  const limited = limitedJoints({ robotId, goal })
  const notes = catalog[robotId].jointNotes ?? {}
  const [open, setOpen] = useState<number | null>(null)
  return (
    <section className="section section-joints">
      <div className="section-head">
        <h2>Joints</h2>
        <button className="link" onClick={resetPose}>
          Reset pose
        </button>
      </div>
      <ul className="joints" onPointerLeave={() => set({ activeJoint: null })}>
        {model.joints.map((joint, i) => {
          const [min, max, value] = [toDeg(joint.min), toDeg(joint.max), toDeg(goal[i])]
          const at = (v: number) => (v - min) / (max - min)
          const zero = Math.min(1, Math.max(0, at(0)))
          const style = {
            '--from': Math.min(zero, at(value)),
            '--to': Math.max(zero, at(value)),
            '--zero': zero,
          } as CSSProperties
          const label = catalog[robotId].joints[i]
          return (
            <li key={joint.name} onPointerEnter={() => set({ activeJoint: i })}>
              <div className="joint-head">
                <span className="joint-index">{i + 1}</span>
                <span>{label}</span>
                {limited.includes(i) && <em>At limit</em>}
                {notes[i] && (
                  <button
                    className="info"
                    aria-expanded={open === i}
                    aria-label={`About the limit of ${label}`}
                    onClick={() => setOpen(open === i ? null : i)}
                  >
                    i
                  </button>
                )}
                <output>{Math.round(value) || 0}°</output>
              </div>
              <input
                type="range"
                className="slider"
                style={style}
                min={min}
                max={max}
                step="any"
                value={value}
                aria-label={`Joint ${i + 1}, ${label}`}
                aria-valuetext={`${value.toFixed(0)} degrees, from ${min.toFixed(0)} to ${max.toFixed(0)}`}
                onFocus={() => set({ activeJoint: i })}
                onBlur={() => set({ activeJoint: null })}
                onChange={(e) => setJoint(i, toRad(Number(e.target.value)))}
                onKeyDown={(e) => {
                  const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
                  if (!way) return
                  e.preventDefault()
                  setJoint(i, toRad(value + way * (e.shiftKey ? 10 : 1)))
                }}
              />
              {notes[i] && (open === i || limited.includes(i)) && <p className="note-small joint-note">{notes[i]}</p>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
