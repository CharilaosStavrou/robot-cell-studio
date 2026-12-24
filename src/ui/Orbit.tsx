import { useEffect, useState } from 'react'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'

/** The camera goes slowly round the cell, and everything else leaves the screen. */
export function startOrbit() {
  useCell.getState().set({ view: '3d', selected: null })
  useStudio.getState().set({ orbit: true, showReach: false })
}

export function Orbit() {
  const [hint, setHint] = useState(true)
  useEffect(() => {
    const end = () => useStudio.getState().set({ orbit: false })
    const key = (e: KeyboardEvent) => ['Escape', 'o', 'O'].includes(e.key) && end()
    const timer = setTimeout(() => setHint(false), 3500)
    window.addEventListener('keydown', key)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <button className="orbit-end" data-hint={hint} onClick={() => useStudio.getState().set({ orbit: false })}>
      Press Escape or click here to end
    </button>
  )
}
