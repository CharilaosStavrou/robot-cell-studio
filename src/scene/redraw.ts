/** What this needs to know of the 3D engine. */
export interface Canvas3d {
  size: { width: number; height: number }
  viewport: { dpr: number }
  frameloop: 'always' | 'demand' | 'never'
  advance: (time: number) => void
}
interface Store {
  subscribe: (heard: (now: Canvas3d, before: Canvas3d) => void) => () => void
}

/**
 * A canvas is empty after its size or its sharpness has changed. The browser would show that until
 * the next frame, which on a slow computer is long enough to see. So it is drawn again at once.
 */
export const drawAtOnce = (store: Store): (() => void) =>
  store.subscribe((now, before) => {
    const same = now.viewport.dpr === before.viewport.dpr && now.size.width === before.size.width && now.size.height === before.size.height
    if (!same && now.frameloop !== 'never') now.advance(performance.now())
  })
