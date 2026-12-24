import { useState } from 'react'
import type { Cell } from '../cell/file.ts'
import { useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { Modal } from './Modal.tsx'

/** A cell from a link, before the user has said yes to it. */
let incoming: Cell | null = null
export function offerShared(cell: Cell) {
  incoming = cell
  useStudio.getState().set({ dialog: 'shared' })
}

export function Shared() {
  const mine = useCell((s) => s.name)
  const [cell] = useState(incoming)
  const close = () => useStudio.getState().set({ dialog: null })
  if (!cell) return null
  return (
    <Modal title="Open the shared cell?" className="share">
      <p>
        The link holds the cell "{cell.name}" with {cell.items.length} {cell.items.length === 1 ? 'object' : 'objects'}. It takes the place of your open cell "{mine}". Undo brings yours back.
      </p>
      <div className="share-row">
        <button
          className="button button-main"
          onClick={() => {
            close()
            useCell.getState().open(cell)
          }}
        >
          Open it
        </button>
        <button className="button" onClick={close}>
          Keep mine
        </button>
      </div>
    </Modal>
  )
}
