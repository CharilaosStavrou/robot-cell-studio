import { catalog } from '../robots/catalog.ts'
import type { CatalogEntry, Spec } from '../robots/catalog.ts'
import { HONEST, humanoidCatalog, humanoidSpecs } from '../robots/humanoidCatalog.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { useStudio } from '../state/store.ts'

export function SpecValue({ spec }: { spec: Spec | null }) {
  return spec ? (
    <>
      <strong>{spec.value}</strong> {spec.unit}
    </>
  ) : (
    <span className="unverified">not verified</span>
  )
}

export function Specs({ robot }: { robot: CatalogEntry }) {
  const { payload, reach, weight } = robot.specs
  const sources = [...new Set([payload, reach, weight, robot.speeds].flatMap((s) => (s ? [s.source] : [])))]
  return (
    <div className="specs">
      <dl>
        <div>
          <dt>Payload</dt>
          <dd><SpecValue spec={payload} /></dd>
        </div>
        <div>
          <dt>Reach</dt>
          <dd><SpecValue spec={reach} /></dd>
        </div>
        <div>
          <dt>Weight</dt>
          <dd><SpecValue spec={weight} /></dd>
        </div>
      </dl>
      <p className="note-small spec-speeds">
        Highest joint speed: {[...new Set([Math.min(...robot.speeds.value), Math.max(...robot.speeds.value)])].join(' to ')}°/s
      </p>
      {robot.specNote && <p className="note-small spec-note">{robot.specNote}</p>}
      {sources.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          {i === 0 ? `Source: ${robot.maker} data sheet` : `Source ${i + 1}`}
        </a>
      ))}
    </div>
  )
}

const HUMANOID_ROWS = { payload: 'Payload', weight: 'Weight', height: 'Height', battery: 'Battery' } as const
/** The figures of a humanoid, each from the page of its maker, and what they do not say. */
export function HumanoidSpecs({ id }: { id: HumanoidId }) {
  const specs = humanoidSpecs[id]
  const { maker, notes } = humanoidCatalog[id]
  return (
    <div className="specs specs-humanoid">
      <dl>
        {(Object.keys(HUMANOID_ROWS) as (keyof typeof HUMANOID_ROWS)[]).map((key) => (
          <div key={key}>
            <dt>{HUMANOID_ROWS[key]}</dt>
            <dd>
              {id === 'g1' && key !== 'height' ? 'about ' : ''}
              <SpecValue spec={specs[key]} />
            </dd>
          </div>
        ))}
      </dl>
      {notes.map((n) => (
        <p key={n} className="note-small spec-note">
          {n}
        </p>
      ))}
      <p className="note-small spec-note">
        {HONEST.walk} {HONEST.grip}
      </p>
      <a href={specs.payload.source} target="_blank" rel="noreferrer">
        Source: {maker}
      </a>
    </div>
  )
}

export function SpecCard() {
  const robot = useStudio((s) => catalog[s.robotId])
  return (
    <section className="spec-card" aria-label="Robot">
      <p className="maker">{robot.maker}</p>
      <h2>{robot.name}</h2>
      <p className="blurb">{robot.blurb}</p>
      <Specs robot={robot} />
    </section>
  )
}
