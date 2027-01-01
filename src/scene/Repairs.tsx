/** A sign over everything that is being repaired, with the time that is left, and a red ring on the floor around it. */
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { CanvasTexture, Group, MeshBasicMaterial, PerspectiveCamera, RingGeometry, SRGBColorSpace, Sprite, SpriteMaterial, Vector3 } from 'three'
import { ROBOT, STAND_RADIUS } from '../cell/check.ts'
import type { Place } from '../cell/check.ts'
import { isHumanoid } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { minutes, nameOfUnit } from '../cell/lineWords.ts'
import type { LineSource } from './LineScene.tsx'

const RED = '#c42a1b'
const ring = new MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false })
const round = new RingGeometry(0.955, 1, 64)
/** Size in pixels, whatever the distance. The picture is twice as fine. */
const [WIDE, HIGH, FINE] = [240, 62, 2]

/** A white spanner on a red disc, and under it what is broken and for how long. */
function draw(canvas: HTMLCanvasElement, text: string) {
  const c = canvas.getContext('2d')!
  c.setTransform(FINE, 0, 0, FINE, 0, 0)
  c.clearRect(0, 0, WIDE, HIGH)
  const disc = (r: number, fill: string) => {
    c.beginPath()
    c.arc(WIDE / 2, 19, r, 0, 7)
    c.fillStyle = fill
    c.fill()
  }
  disc(19, '#fff')
  disc(17, RED)
  c.save()
  c.translate(WIDE / 2, 19)
  c.rotate(Math.PI / 4)
  c.scale(0.31, 0.31)
  c.fillStyle = '#fff'
  c.fillRect(-8, -14, 16, 48)
  c.beginPath()
  c.arc(0, -22, 19, 0, 7)
  c.fill()
  c.beginPath()
  c.arc(0, 32, 11, 0, 7)
  c.fill()
  // The open end.
  c.fillStyle = RED
  c.fillRect(-7, -44, 14, 24)
  c.restore()
  c.font = '600 12.5px "Instrument Sans Variable", system-ui, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const half = Math.min(WIDE / 2, c.measureText(text).width / 2 + 8)
  c.beginPath()
  c.roundRect(WIDE / 2 - half, 42, half * 2, 20, 6)
  c.fillStyle = RED
  c.fill()
  c.fillStyle = '#fff'
  c.fillText(text, WIDE / 2, 52.5, WIDE - 12)
}

/** How high over an item the sign hangs, and how wide the ring around it is. */
const over = ({ kind, size }: Item) => ({ high: size[2] + (kind === 'conveyor' ? 0.75 : 0.35), wide: kind === 'conveyor' || isHumanoid(kind) ? 0.5 : Math.hypot(size[0], size[1]) / 2 + 0.1 })
const at = new Vector3()

const SLOTS = [0, 1, 2, 3, 4]
/** One unit of each kind can be broken, and two conveyors, so five signs are enough. */
/** `top` is the height in pixels of what covers the picture at its upper edge. */
export function Repairs({ place, source, robot, top }: { place: Place; source: LineSource; robot: string; top: number }) {
  // The picture may stand still, so it is drawn again when the shift is another one.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate())
  const groups = useRef<(Group | null)[]>([])
  const signs = useMemo(
    () =>
      SLOTS.map(() => {
        const canvas = document.createElement('canvas')
        canvas.width = WIDE * FINE
        canvas.height = HIGH * FINE
        const map = new CanvasTexture(canvas)
        map.colorSpace = SRGBColorSpace
        return { canvas, map, material: new SpriteMaterial({ map, toneMapped: false, depthTest: false }), text: '' }
      }),
    [],
  )
  useEffect(() => () => signs.forEach((s) => (s.map.dispose(), s.material.dispose())), [signs])
  useFrame(({ camera, size }) => {
    const f = source.now()
    for (const i of SLOTS) {
      const g = groups.current[i]
      if (!g) continue
      const repair = f?.repairs[i]
      const item = repair && repair.id !== ROBOT ? f!.items.find((o) => o.id === repair.id) : undefined
      // The mobile robot can be outside the cell. Then there is nothing to put a sign over.
      g.visible = repair !== undefined && (item !== undefined || repair.id === ROBOT)
      if (!g.visible) continue
      const { high, wide } = item ? over(item) : { high: 1.9, wide: STAND_RADIUS + 0.15 }
      const on = item ?? { ...place, z: 0 }
      g.position.set(on.x, 0, -on.y)
      const sprite = g.children[0] as Sprite
      sprite.position.y = on.z + high
      g.children[1].scale.setScalar(wide)
      const far = at.set(on.x, on.z + high, -on.y).distanceTo(camera.position)
      const pixel = (2 * far * Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360)) / size.height
      // A sign that would hang over the edge of the picture comes down as far as it has to.
      const above = ((at.project(camera).y - 1) * size.height) / 2 + HIGH + 8 + top
      if (above > 0) sprite.position.y -= above * pixel * 1.1
      sprite.scale.set(WIDE * pixel, HIGH * pixel, 1)
      const sign = signs[i]
      const text = `${nameOfUnit(repair!, robot, item)}: repair, ${minutes(repair!.left)} left`
      if (text === sign.text) continue
      sign.text = text
      draw(sign.canvas, text)
      sign.map.needsUpdate = true
    }
  }, -1)
  return (
    <>
      {SLOTS.map((i) => (
        <group key={i} ref={(g) => void (groups.current[i] = g)} visible={false}>
          <sprite material={signs[i].material} center={[0.5, 0]} renderOrder={5} />
          <mesh geometry={round} material={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} />
        </group>
      ))}
    </>
  )
}
