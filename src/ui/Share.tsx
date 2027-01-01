import { useEffect, useState } from 'react'
import { MAX_LINK, linkFor } from '../cell/share.ts'
import { currentCell, useCell } from '../state/cell.ts'
import { exportCell } from './Cells.tsx'
import { Modal } from './Modal.tsx'

export default function Share() {
  const say = useCell((s) => s.say)
  const [cell] = useState(currentCell)
  // Null while it is made, false when the cell is too large.
  const [link, setLink] = useState<string | false | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    linkFor(cell, location.href).then((l) => setLink(l ?? false), () => setLink(false))
  }, [cell])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link as string)
      setCopied(true)
    } catch {
      document.querySelector<HTMLInputElement>('.share-link input')?.select()
    }
  }
  const report = async () => {
    setBusy(true)
    try {
      const { saveReport } = await import('../report/report.ts')
      if ((await saveReport(cell)) === false) say('The report has no page about the cost yet. Open "Compare robots" once, so that both robots are planned, and make it again.')
    } catch {
      say('The report could not be made. Please try again.', true)
    }
    setBusy(false)
  }
  return (
    <Modal title="Share" className="share">
      <h3>As a link</h3>
      {link === false ? (
        <p className="note-small">This cell is too large for a link of {MAX_LINK} characters. Send it as a file instead.</p>
      ) : (
        <>
          <div className="share-link">
            <input readOnly aria-label="Link to this cell" value={link ?? 'Making the link…'} onFocus={(e) => e.target.select()} />
            <button className="button button-main" disabled={!link} onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <p className="note-small">The whole cell is in the link. Nothing is stored on a server, and later changes need a new link.</p>
        </>
      )}
      <h3>As a file</h3>
      <div className="share-row">
        <button className="button" onClick={() => exportCell()}>
          Save the cell (JSON)
        </button>
        <button className="button" disabled={busy} onClick={() => void report()}>
          {busy ? 'Making the report…' : cell.cost ? 'Report with the cost (PDF)' : 'One-page report (PDF)'}
        </button>
      </div>
      <p className="note-small">The file opens in the app again with "Cells". The report has the 3D picture as you see it now, the layout with dimensions, the results and what was assumed.</p>
    </Modal>
  )
}
