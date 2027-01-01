import { catalog, extras } from '../robots/catalog.ts'
import { humanoidCatalog, DEX3_PAGE, HONEST, TURN_SPEED, WALK_SPEED } from '../robots/humanoidCatalog.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { parts } from '../robots/models.ts'
import type { ModelId } from '../robots/models.ts'
import { Modal } from './Modal.tsx'

const entries = { ...catalog, ...extras, ...humanoidCatalog }
/** The commit of the MuJoCo Menagerie that both humanoids come from. A test keeps it equal to the data of the models, which are not loaded here. */
export const HUMANOID_COMMIT = '0b8773a'

const KEYS = [
  ['N, Shift N', 'Select the next or previous object. While the app asks for a part or a place, Enter chooses it.'],
  ['Arrows', 'Move the selected object by 50 mm, or by 1 mm with Shift'],
  ['R, Shift R', 'Turn it by 15° one way or the other'],
  ['Delete, Ctrl D', 'Remove or duplicate it'],
  ['Ctrl Z, Ctrl Y', 'Undo and redo. On a Mac, use ⌘.'],
  ['1, 2, 3, 4', 'Look at the whole cell, from the front, the side or the top'],
  ['Space', 'Play or pause'],
  ['O', 'Slow orbit without the controls, for a recording'],
  ['Escape', 'Stop, close or let go'],
] as const

export function Credits() {
  return (
    <Modal title="Credits and method" className="credits">
      <p className="lead">
        Not affiliated with the manufacturers. Robot names and trademarks belong to their owners and are used only to say
        which robot a model shows.
      </p>
      <p className="lead">
        This is a planning and learning tool. It is not a safety assessment and it does not replace the manufacturer's
        manuals or software.
      </p>
      <h3>Keyboard</h3>
      <dl className="keys">
        {KEYS.map(([keys, text]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <h3>Robot models</h3>
      <ul className="credit-list">
        {(Object.keys(entries) as (ModelId | HumanoidId)[]).map((id) => {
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
                , commit {id === 'apollo' || id === 'g1' ? HUMANOID_COMMIT : parts[id].source.commit.slice(0, 7)}.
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
      <h3>How a humanoid moves</h3>
      <p className="lead">
        Every footstep is planned on a free way over the floor, and the angles of legs and arms are solved from where the feet and the
        palms have to be. A foot on the floor does not slide. Joint limits, collisions with the cell, the arm, the MiR250 and its own body, and
        the centre of mass above the feet while it stands and lifts are checked in steps of 10 ms. {HONEST.walk} {HONEST.grip}
      </p>
      <p className="lead">
        The limit of 3 kg for a box in the hands of the G1 is our reading of the value that Unitree gives for the arm. Unitree tested the{' '}
        <a href={DEX3_PAGE} target="_blank" rel="noreferrer">
          Dex3-1 hand
        </a>{' '}
        with 500 g on a 5 cm cylinder. The fingers of Apollo do not move, because the joints in its model are fixed.
      </p>
      <p className="lead">
        Assumed, because no maker gives a value: both humanoids walk at {WALK_SPEED.usual} m/s and turn on the spot at {TURN_SPEED} degrees per second. The time for
        bending and gripping, for a battery swap and for charging is assumed too. The battery goes down evenly from the one number that each maker gives.
      </p>
      <h3>How breakdowns and OEE are worked out</h3>
      <p className="lead">
        Nobody publishes how often a robot in a cell like this one breaks down, so both times are assumptions that you set. 200 shifts are drawn by chance, the same
        ones on every computer, and you see their average. OEE is availability × performance × quality. It compares a robot with its own best, not with another robot.
      </p>
      <h3>How a humanoid is compared with an arm</h3>
      <p className="lead">
        Each side has only the robot that does the job in its cell. The boxes, their places and the shift are the same. The sentence at the top is made from
        the calculated times only. Safety, grip and balance while walking are not in it. Cost is only in it when you type in prices: the app knows none, and its example
        numbers are invented and marked. A difference between Apollo and the G1 comes from our assumptions
        and from their size, not from measured speeds.
      </p>
      <h3>How collisions are found</h3>
      <p className="lead">
        Every link and object is replaced by a few simple solid shapes, and the app checks whether these overlap in the pose
        you see. When a task is planned, it checks the whole way there as well, with the part in the gripper. The shapes are close to the real ones but not exact, so a warning can come
        up to about 20 mm early, and a light touch can be missed.
      </p>
      <p className="lead">
        Tables, conveyors, boxes, pallets, fences, the CNC machine, the vacuum gripper and the battery station are generic shapes drawn for this app. The
        numbers of the vacuum gripper are those of the OnRobot VG10. The grippers are shown without the adapter plate some robots need.
      </p>
    </Modal>
  )
}
