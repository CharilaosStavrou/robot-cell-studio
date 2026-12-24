import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useStudio } from '../state/store.ts'

/** Native dialog: it traps focus, closes with Escape and gives focus back. */
export function Modal({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const set = useStudio((s) => s.set)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      aria-label={title}
      onCancel={() => set({ dialog: null })}
      onClick={(e) => e.target === ref.current && set({ dialog: null })}
    >
      <div className="modal-body">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="button" onClick={() => set({ dialog: null })}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
