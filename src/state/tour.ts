/** The guided tour: six stops of five seconds, in the full line. The cell of the user is only put aside. */
import { create } from 'zustand'
import { examples } from '../cell/examples.ts'
import { reducedMotion } from '../scene/motion.ts'
import { borrowCell } from './cell.ts'
import { usePlay } from './play.ts'
import { useStudio } from './store.ts'

export interface Stop {
  /** What gets a frame around it. The first one that is on screen counts. */
  at: string | null
  title: string
  text: string
}
export const STOP_SECONDS = 5
export const stops: Stop[] = [
  { at: null, title: 'This is a robot cell', text: 'A mobile robot brings raw parts, the arm feeds the machine, and the finished parts leave again.' },
  { at: '.palette', title: 'Build it like a plan', text: 'Drag tables, conveyors and machines onto the floor. Press 2D for a drawing with dimensions.' },
  { at: '.chip-which', title: 'Find the right arm', text: 'The app checks load and reach for six real arms and says why one fits or not.' },
  { at: '.panel', title: 'Teach without code', text: 'Click a part, then where it goes. Every movement is planned and checked for collisions.' },
  { at: '.timeline', title: 'Watch and measure', text: 'Play a whole shift. You see parts per hour, who waits for whom, and what slows the line down.' },
  { at: '.chip-compare', title: 'Compare and share', text: 'Put two arms side by side, then send the cell as a link or as a one-page report.' },
]

interface Tour {
  step: number | null
  playing: boolean
  go: (step: number) => void
  start: () => void
  end: () => void
}
let giveBack: (() => void) | null = null

export const useTour = create<Tour>((set, get) => ({
  step: null,
  playing: true,
  go(step) {
    if (step >= stops.length) return get().end()
    set({ step: Math.max(0, step) })
  },
  start() {
    if (giveBack) return
    usePlay.getState().reset()
    const { showReach, set: setStudio, resetView } = useStudio.getState()
    const { speed } = usePlay.getState()
    const back = borrowCell(structuredClone(examples[0].cell))
    giveBack = () => {
      usePlay.getState().reset()
      usePlay.setState({ speed })
      back()
      setStudio({ showReach })
      resetView()
    }
    setStudio({ dialog: 'tour', showReach: false })
    resetView()
    usePlay.setState({ speed: 1 })
    usePlay.getState().playWhenReady()
    // Someone who asked for less motion turns the pages by hand.
    set({ step: 0, playing: !reducedMotion() })
  },
  end() {
    giveBack?.()
    giveBack = null
    set({ step: null })
    useStudio.getState().set({ dialog: 'start' })
  },
}))
