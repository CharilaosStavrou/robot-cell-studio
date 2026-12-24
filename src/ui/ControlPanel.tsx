import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { toDeg, toRad } from '../kinematics/math.ts'
import type { Vec3 } from '../kinematics/math.ts'
import { catalog } from '../robots/catalog.ts'
import { models } from '../robots/models.ts'
import { limitedJoints, useStudio } from '../state/store.ts'
import { Specs } from './SpecCard.tsx'
import { Dock } from './Dock.tsx'

type Tab = 'robot' | 'tool' | 'joints'
const tabs: { id: Tab; label: string }[] = [
  { id: 'robot', label: 'Robot' },
  { id: 'tool', label: 'Tool' },
  { id: 'joints', label: 'Joints' },
]

/** Side panel on wide screens, tabbed sheet on phones. */
export function ControlPanel() {
  const [tab, setTab] = useState<Tab>('robot')
  const started = useStudio((s) => s.started)
  return (
    <aside className="panel" data-tab={tab} aria-label="Controls" inert={!started}>
      <div className="tabs" role="group" aria-label="Controls to show">
        {tabs.map((t) => (
          <button key={t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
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
    </section>
  )
}

function ToolSection() {
  const { gizmo, set, lockAngle, setLockAngle, pointDown, target } = useStudio()
  return (
    <section className="section section-tool">
      <div className="section-head">
        <h3>Tool</h3>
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
          <PositionField key={name} name={name} axis={i} value={target.pos[i]} />
        ))}
      </div>
      <p className="note-small">Millimetres from the centre of the robot base.</p>
      <div className="row">
        <label className="switch">
          <input type="checkbox" checked={lockAngle} onChange={(e) => setLockAngle(e.target.checked)} />
          <span>Lock tool angle</span>
        </label>
        <button className="link" onClick={pointDown}>
          Point down
        </button>
      </div>
    </section>
  )
}

function PositionField({ name, axis, value }: { name: string; axis: number; value: number }) {
  const shown = String(Math.round(value * 1000))
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [shown])

  const move = (mm: number) => {
    const { target, moveTool } = useStudio.getState()
    const pos = [...target.pos] as Vec3
    pos[axis] = mm / 1000
    moveTool(pos)
  }
  const commit = () => {
    const mm = draft === null ? NaN : Number(draft.replace(',', '.'))
    if (draft !== null && draft.trim() !== '' && Number.isFinite(mm)) move(Math.max(-5000, Math.min(5000, mm)))
    setDraft(null)
  }
  return (
    <label className={`field field-${name.toLowerCase()}`}>
      <span>{name}</span>
      <input
        inputMode="numeric"
        aria-label={`${name} position in millimetres`}
        value={draft ?? shown}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setDraft(null)
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const step = (e.shiftKey ? 1 : 10) * (e.key === 'ArrowUp' ? 1 : -1)
            move(Number(shown) + step)
          }
        }}
      />
    </label>
  )
}

function JointSection() {
  const { robotId, goal, setJoint, resetPose, set } = useStudio()
  const model = models[robotId]
  const limited = limitedJoints({ robotId, goal })
  return (
    <section className="section section-joints">
      <div className="section-head">
        <h3>Joints</h3>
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
            </li>
          )
        })}
      </ul>
    </section>
  )
}
