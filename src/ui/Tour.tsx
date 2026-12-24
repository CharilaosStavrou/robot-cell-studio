import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { STOP_SECONDS, stops, useTour } from '../state/tour.ts'

interface Box { x: number; y: number; w: number; h: number }
/** Where the thing is, or null when this screen does not show it. */
function find(selector: string | null): Box | null {
  const r = selector && document.querySelector(selector)?.getBoundingClientRect()
  return r && r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
}
const CARD = { w: 320, h: 190, gap: 18 }
/** Beside the thing, on the side with room for the card. */
function beside(b: Box | null): CSSProperties {
  const [W, H] = [innerWidth, innerHeight]
  if (!b || W <= 860) return W <= 860 && b && b.y > H / 2 ? { left: 12, right: 12, top: 66 } : { left: W <= 860 ? Math.max(12, W / 2 - CARD.w / 2) : W * 0.17, top: W <= 860 ? H * 0.34 : 96 }
  const keep = (v: number, size: number, room: number) => Math.min(room - size - 16, Math.max(16, v))
  if (b.x > W * 0.6 && b.h > 200) return { left: b.x - CARD.w - CARD.gap, top: keep(b.y + 30, CARD.h, H) }
  if (b.x < W * 0.2 && b.h > 200 && b.w < W * 0.4) return { left: b.x + b.w + CARD.gap, top: keep(b.y + 20, CARD.h, H) }
  if (b.y > H / 2) return { left: keep(b.x + b.w / 2 - CARD.w / 2, CARD.w, W), top: b.y - CARD.h - CARD.gap }
  return { left: keep(b.x + b.w / 2 - CARD.w / 2, CARD.w, W), top: b.y + b.h + CARD.gap }
}

export function Tour() {
  const { step, playing, go, end } = useTour()
  const ref = useRef<HTMLDialogElement>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [passed, setPassed] = useState(0)
  const at = step ?? 0
  const stop = stops[at]
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    const look = () => setBox(find(stop.at))
    look()
    const again = setInterval(look, 400) // panels open and grow while the example loads
    window.addEventListener('resize', look)
    return () => {
      clearInterval(again)
      window.removeEventListener('resize', look)
    }
  }, [stop])
  useEffect(() => setPassed(0), [at])
  useEffect(() => {
    if (!playing) return
    const every = 0.1
    const timer = setInterval(() => setPassed((p) => p + every), every * 1000)
    return () => clearInterval(timer)
  }, [playing, at])
  useEffect(() => {
    if (passed >= STOP_SECONDS) go(at + 1)
  }, [passed, at, go])
  const last = at === stops.length - 1
  return (
    <dialog
      ref={ref}
      className="tour"
      aria-label="Guided tour"
      onCancel={(e) => {
        e.preventDefault()
        end()
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(at + 1)
        if (e.key === 'ArrowLeft') go(at - 1)
      }}
    >
      {box ? <div className="tour-ring" style={{ left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12 }} /> : <div className="tour-dim" />}
      <section className="tour-card" style={beside(box)}>
        <div className="tour-steps" aria-hidden="true">
          {stops.map((s, i) => (
            <i key={s.title}>
              <b style={{ transform: `scaleX(${i < at ? 1 : i === at ? Math.min(1, passed / STOP_SECONDS) : 0})` }} />
            </i>
          ))}
        </div>
        <div aria-live="polite">
          <h2>{stop.title}</h2>
          <p>{stop.text}</p>
        </div>
        <div className="tour-buttons">
          <button className="link" onClick={end}>
            Skip
          </button>
          <span>
            <button className="button" disabled={at === 0} onClick={() => go(at - 1)}>
              Back
            </button>
            <button className="button" onClick={() => useTour.setState({ playing: !playing })}>
              {playing ? 'Pause' : 'Play'}
            </button>
            <button className="button tour-next" autoFocus onClick={() => go(at + 1)}>
              {last ? 'Finish' : 'Next'}
            </button>
          </span>
        </div>
      </section>
    </dialog>
  )
}
