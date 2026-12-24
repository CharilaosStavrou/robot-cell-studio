import { useEffect, useRef, useState } from 'react'
import { useLine } from '../state/line.ts'
import { SECONDS, cardText, endPerf, perfText, qualityText, usePerf } from '../state/perf.ts'
import type { PerfResult } from '../state/perf.ts'

/** Lies over the page during the test, so that nothing gets changed, and shows the result after it. */
export function Perf() {
  const { phase, left, why, result } = usePerf()
  const progress = useLine((s) => s.progress)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  const busy = phase === 'prepare' || phase === 'warm' || phase === 'run'
  const share = phase === 'prepare' ? (progress ? progress.done / progress.of : 0) : phase === 'run' ? 1 - left / SECONDS : 0
  return (
    <dialog
      ref={ref}
      className={busy ? 'perf perf-busy' : 'perf'}
      aria-label="Performance test"
      onCancel={(e) => {
        e.preventDefault()
        endPerf()
      }}
    >
      {busy ? (
        <>
          <div>
            <strong>{phase === 'prepare' ? 'Preparing the full line example' : phase === 'warm' ? 'Starting' : `Measuring: ${left} s left`}</strong>
            <p>Your own cell comes back afterwards.</p>
            <div className="progress">
              <span style={{ transform: `scaleX(${share})` }} />
            </div>
          </div>
          <button className="button" onClick={endPerf}>
            Cancel
          </button>
        </>
      ) : result && phase === 'done' ? (
        <Result result={result} />
      ) : (
        <>
          <h2>The test did not finish</h2>
          <p>{why}</p>
          <div className="perf-buttons">
            <button className="button button-main" onClick={endPerf}>
              Close
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}

function Result({ result }: { result: PerfResult }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(perfText(result))
      setCopied('yes')
    } catch {
      setCopied('no') // the browser does not allow it, so the text is shown to be copied by hand
    }
  }
  useEffect(() => {
    if (copied === 'no') text.current?.select()
  }, [copied])
  return (
    <>
      <h2>Performance test</h2>
      <dl className="perf-big">
        <div>
          <dt>Average FPS</dt>
          <dd>{Math.round(result.average)}</dd>
        </div>
        <div>
          <dt>Lowest FPS</dt>
          <dd>{Math.round(result.lowest)}</dd>
        </div>
      </dl>
      <dl className="perf-rows">
        <dt>Quality level</dt>
        <dd>{qualityText(result)}</dd>
        <dt>Graphics card</dt>
        <dd>{cardText(result.card)}</dd>
        <dt>Slowest frame</dt>
        <dd>{Math.round(result.slowest)} ms</dd>
        <dt>Picture</dt>
        <dd>{result.pixels} pixels</dd>
      </dl>
      <p className="note-small">
        The full line example played for {SECONDS} seconds. The lowest value is the slowest second. A screen with 60 Hz never shows more than 60 FPS.
      </p>
      {copied === 'no' && <textarea ref={text} readOnly rows={7} aria-label="Result as text" value={perfText(result)} />}
      <div className="perf-buttons">
        <button className="button button-main" onClick={() => void copy()}>
          {copied === 'yes' ? 'Copied' : 'Copy result'}
        </button>
        <button className="button" onClick={endPerf}>
          Close
        </button>
      </div>
    </>
  )
}
