/** A new size empties the 3D picture, so it has to be drawn again in the same moment, and only then. */
import { expect, it } from 'vitest'
import { createStore } from 'zustand/vanilla'
import { drawAtOnce } from '../src/scene/redraw.ts'
import type { Canvas3d } from '../src/scene/redraw.ts'

/** The part of the 3D engine that matters here: a new size or sharpness gives an empty picture, and drawing fills it. */
function engine(frameloop: Canvas3d['frameloop'] = 'demand') {
  const picture = { filled: true, drawn: 0 }
  const store = createStore<Canvas3d>(() => ({
    size: { width: 900, height: 600 }, viewport: { dpr: 1.25 }, frameloop,
    advance: () => {
      picture.filled = true
      picture.drawn++
    },
  }))
  store.subscribe((now, before) => {
    if (now.size !== before.size || now.viewport.dpr !== before.viewport.dpr) picture.filled = false
  })
  return { picture, store, stop: drawAtOnce(store) }
}

it('never leaves an empty picture when the sharpness or the size changes', () => {
  const { picture, store } = engine()
  store.setState({ viewport: { dpr: 1 } })
  expect(picture).toEqual({ filled: true, drawn: 1 })
  store.setState({ size: { width: 700, height: 500 } })
  expect(picture).toEqual({ filled: true, drawn: 2 })
})
it('draws nothing extra for any other change, and nothing while the scene is not shown', () => {
  const { picture, store, stop } = engine()
  store.setState({ advance: store.getState().advance })
  store.setState({ viewport: { dpr: 1.25 } })
  expect(picture.drawn).toBe(0)
  stop()
  store.setState({ viewport: { dpr: 1 } })
  expect(picture.drawn).toBe(0)
  const hidden = engine('never')
  hidden.store.setState({ viewport: { dpr: 1 } })
  expect(hidden.picture.drawn).toBe(0)
})
