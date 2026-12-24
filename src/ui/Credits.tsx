import { catalog, extras } from '../robots/catalog.ts'
import { parts } from '../robots/models.ts'
import type { ModelId } from '../robots/models.ts'
import { Modal } from './Modal.tsx'

const entries = { ...catalog, ...extras }

export function Credits() {
  return (
    <Modal title="Credits" className="credits">
      <p className="lead">
        Not affiliated with the manufacturers. Robot names and trademarks belong to their owners and are used only to say
        which robot a model shows.
      </p>
      <p className="lead">
        This is a planning and learning tool. It is not a safety assessment and it does not replace the manufacturer's
        manuals or software.
      </p>
      <h3>Robot models</h3>
      <ul className="credit-list">
        {(Object.keys(entries) as ModelId[]).map((id) => {
          const { name, maker, license } = entries[id]
          return (
            <li key={id}>
              <h4>
                {maker} {name}
              </h4>
              <p>{license.holders}</p>
              <p>
                <a href={license.originUrl} target="_blank" rel="noreferrer">
                  {license.origin}
                </a>
                , commit {parts[id].source.commit.slice(0, 7)}.
              </p>
              <p>{license.changes}</p>
              <p>
                <a href={license.text} target="_blank" rel="noreferrer">
                  {license.name} license
                </a>
              </p>
            </li>
          )
        })}
      </ul>
      <h3>Lighting and type</h3>
      <ul className="credit-list">
        <li>
          <h4>Studio Small 03</h4>
          <p>
            HDRI by Greg Zaal,{' '}
            <a href="https://polyhaven.com/a/studio_small_03" target="_blank" rel="noreferrer">
              Poly Haven
            </a>
            , CC0. Reduced to 512 pixels wide.
          </p>
        </li>
        <li>
          <h4>Instrument Sans</h4>
          <p>
            <a href="/licenses/instrument-sans.txt" target="_blank" rel="noreferrer">
              SIL Open Font License 1.1
            </a>
          </p>
        </li>
      </ul>
      <h3>How the arm moves</h3>
      <p className="lead">
        Joint positions, axes and limits come from the source models. The app solves the joint angles numerically and
        keeps every joint inside its limits. While you drag, it takes the solution closest to the present pose and changes
        posture only when it finds no way on.
      </p>
      <h3>How collisions are found</h3>
      <p className="lead">
        Every link and object is replaced by a few simple solid shapes, and the app checks whether these overlap in the pose
        you see. It does not check the way there. The shapes are close to the real ones but not exact, so a warning can come
        up to about 20 mm early, and a light touch can be missed.
      </p>
      <p className="lead">
        Tables, conveyors, boxes, pallets, fences and the CNC machine are generic shapes drawn for this app. The gripper is
        shown without the adapter plate some robots need.
      </p>
    </Modal>
  )
}
