import { useEffect, useRef, useState } from 'react'
import { examples } from '../cell/examples.ts'
import type { Example } from '../cell/examples.ts'
import { loadRobot } from '../robots/load.ts'
import { useCompare } from '../state/compare.ts'
import { useCell } from '../state/cell.ts'
import { usePlay } from '../state/play.ts'
import { humanoidOf } from '../cell/items.ts'
import { warmUp } from '../state/stored.ts'
import { useStudio } from '../state/store.ts'
import { useTour } from '../state/tour.ts'

const SEEN = 'rcs-start-seen'
/** The start screen opens once per visit. After that, the name of the app opens it. */
export function wantsStart(): boolean {
  try {
    if (sessionStorage.getItem(SEEN)) return false
    sessionStorage.setItem(SEEN, '1')
    return true
  } catch {
    return true // storage can be blocked
  }
}

/** The pictures come first. On a slow connection the robots, which are much larger, would hold them up. */
export async function picturesSeen(screen: Element | null = document.querySelector('.start')): Promise<void> {
  const pictures = [...(screen?.querySelectorAll('img') ?? [])].slice(0, 3)
  const done = (img: HTMLImageElement) =>
    img.complete || new Promise((r) => ['load', 'error'].forEach((e) => img.addEventListener(e, r, { once: true })))
  const left = new Promise((r) => {
    const stop = useStudio.subscribe((s) => s.dialog !== 'start' && (stop(), r(0)))
  })
  await Promise.race([Promise.all(pictures.map(done)), left, new Promise((r) => setTimeout(r, 6000))])
}

export function Start() {
  const { name, items, open, clear, set } = useCell()
  const ref = useRef<HTMLDialogElement>(null)
  // On a desktop the live cell plays behind this. Without it there is a picture.
  const live = useStudio((s) => s.showcase)
  const setStudio = useStudio((s) => s.set)
  const close = () => setStudio({ dialog: null })
  const show = ({ cell, plays, against }: Example) => {
    open(structuredClone(cell))
    // Start with the problem in view: the part and its load.
    set({ selected: cell.task?.part ?? null, view: '3d' })
    close()
    if (against) {
      useCompare.setState({ wish: against })
      return setStudio({ dialog: 'compare' })
    }
    if (plays) usePlay.getState().playWhenReady()
  }
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    // While the visitor reads, the examples get ready to open at once.
    let here = true
    void picturesSeen(dialog).then(() => {
      if (!here) return
      // What a humanoid needs is loaded when it is asked for.
      examples.forEach((e) => e.plays && !humanoidOf(e.cell.items) && warmUp(e.id))
      void loadRobot('ur10e').catch(() => {})
      void loadRobot('gripper2f85').catch(() => {})
    })
    return () => {
      here = false
      dialog.close()
    }
  }, [])
  return (
    <dialog ref={ref} className="start" data-live={live} aria-label="Start" onCancel={close}>
      <div className="start-hero">
        <h2>Robot Cell Studio</h2>
        <p>Design a robot cell with real robot models. Teach it a task without code, and see how many parts it makes.</p>
        <div className="start-own">
          {items.length > 0 ? (
            <button className="button button-main" onClick={close}>
              Continue with {name}
            </button>
          ) : (
            <button className="button button-main" onClick={() => useTour.getState().start()}>
              Take the 30-second tour
            </button>
          )}
          {items.length > 0 && (
            <button className="button" onClick={() => useTour.getState().start()}>
              Tour, 30 seconds
            </button>
          )}
          <button
            className="button"
            onClick={() => {
              if (items.length) clear()
              close()
            }}
          >
            New empty cell
          </button>
        </div>
      </div>
      <section className="start-examples">
        <h3>Open an example</h3>
        <div className="start-cards">
          {examples.map((e, i) => (
            <button key={e.id} className="example" onClick={() => show(e)}>
              {humanoidOf(e.cell.items) ? <LatePicture src={`/examples/${e.id}.webp`} /> : <img src={`/examples/${e.id}.webp`} alt="" width="768" height="480" loading={i < 3 ? 'eager' : 'lazy'} />}
              <span>
                <strong>{e.title}</strong>
                {e.text}
              </span>
            </button>
          ))}
        </div>
        <p className="note-small">
          {items.length > 0 && 'Opening an example replaces your open cell. Undo brings it back. '}
          Times are estimates and this is not a safety assessment. Not affiliated with the robot manufacturers.{' '}
          <button className="link" onClick={() => setStudio({ dialog: 'credits' })}>
            Credits and method
          </button>
        </p>
      </section>
    </dialog>
  )
}

/** Loaded only when it comes into view. The lazy loading of the browser begins much earlier. */
function LatePicture({ src }: { src: string }) {
  const ref = useRef<HTMLImageElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: '120px' })
    watch.observe(ref.current!)
    return () => watch.disconnect()
  }, [])
  return <img ref={ref} src={near ? src : undefined} alt="" width="768" height="480" />
}
