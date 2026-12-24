import { useEffect, useRef, useState } from 'react'
import { MAX_FILE, fileName, writeCell } from '../cell/file.ts'
import { currentCell, forgetCell, saveCell, savedCells, useCell } from '../state/cell.ts'
import { useStudio } from '../state/store.ts'
import { Modal } from './Modal.tsx'

const day = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Reads a chosen or dropped file. A file that cannot be used only leads to a message. */
export async function openFile(file: File | undefined): Promise<boolean> {
  const { importText, say } = useCell.getState()
  if (!file) return false
  if (file.size > MAX_FILE) {
    say('This file is too large to be a cell. Your cell has not changed.', true)
    return false
  }
  try {
    return importText(await file.text())
  } catch {
    say('The browser could not read this file. Your cell has not changed.', true)
    return false
  }
}

export function exportCell() {
  const cell = currentCell()
  const url = URL.createObjectURL(new Blob([writeCell(cell)], { type: 'application/json' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName(cell.name) })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export function Cells() {
  const { name, items, rename, open, clear, say, toast } = useCell()
  const close = () => useStudio.getState().set({ dialog: null })
  const [list, setList] = useState(savedCells)
  const [draft, setDraft] = useState(name)
  const picker = useRef<HTMLInputElement>(null)
  // An error that was read here must not show up again once the dialog is closed.
  useEffect(
    () => () => {
      if (useCell.getState().toast?.bad) useCell.getState().set({ toast: null })
    },
    [],
  )
  const replaces = list.some((s) => s.name === draft.trim())

  const save = () => {
    rename(draft)
    if (saveCell(currentCell())) say(`Saved "${useCell.getState().name}" in this browser`)
    else say('This browser did not let the app save. Export the cell to a file instead.', true)
    setList(savedCells())
  }
  return (
    <Modal title="Cells" className="cells">
      <form
        className="cell-save"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label>
          <span>Name of this cell</span>
          <input value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} />
        </label>
        <button className="button button-main">{replaces ? 'Save again' : 'Save'}</button>
      </form>
      <div className="cell-files">
        <button className="button" onClick={() => { rename(draft); exportCell() }}>
          Export file
        </button>
        <button className="button" onClick={() => picker.current?.click()}>
          Import file
        </button>
        <button className="button" onClick={() => { clear(); close() }} disabled={items.length === 0}>
          New empty cell
        </button>
        <button className="button" onClick={() => useStudio.getState().set({ dialog: 'start' })}>
          Examples
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = '' // so the same file can be chosen again
            if (await openFile(file)) close()
          }}
        />
      </div>
      {toast?.bad && (
        <p className="cell-error" role="alert">
          {toast.text}
        </p>
      )}
      <h3>Saved in this browser</h3>
      {list.length === 0 ? (
        <p className="note-small">Nothing yet. Cells stay on this device until you delete them or clear the browser data.</p>
      ) : (
        <ul className="cell-list">
          {list.map((s) => (
            <li key={s.name}>
              <div>
                <strong>{s.name}</strong>
                <span>
                  {s.cell.items.length} {s.cell.items.length === 1 ? 'object' : 'objects'}, {day(s.saved)}
                </span>
              </div>
              <button className="button" onClick={() => { open(s.cell); close() }}>
                Open
              </button>
              <button
                className="link"
                aria-label={`Delete ${s.name}`}
                onClick={() => {
                  forgetCell(s.name)
                  setList(savedCells())
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="note-small">Opening or clearing a cell can be undone. The open cell is kept when you close the page.</p>
    </Modal>
  )
}
