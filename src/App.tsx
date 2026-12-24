import { lazy, Suspense, useEffect } from 'react'
import { catalog } from './robots/catalog.ts'
import { useStudio } from './state/store.ts'
import { ControlPanel } from './ui/ControlPanel.tsx'
import { Credits } from './ui/Credits.tsx'
import { Dock } from './ui/Dock.tsx'
import { Header } from './ui/Header.tsx'
import { SpecCard } from './ui/SpecCard.tsx'
import { Status } from './ui/Status.tsx'

// The page and its controls appear while the 3D engine is still downloading.
const Studio = lazy(() => import('./scene/Studio.tsx').then((m) => ({ default: m.Studio })))
const Gallery = lazy(() => import('./ui/Gallery.tsx'))
const Thumb = import.meta.env.DEV ? lazy(() => import('./ui/Thumb.tsx')) : null
const thumb = new URLSearchParams(location.search).get('thumb')

export function App() {
  return Thumb && thumb ? (
    <Suspense>
      <Thumb id={thumb} />
    </Suspense>
  ) : (
    <Main />
  )
}

function Main() {
  const dialog = useStudio((s) => s.dialog)
  useEffect(() => {
    const s = useStudio.getState()
    void s.selectRobot(s.robotId)
  }, [])
  return (
    <div className="app">
      <main className="stage">
        <Suspense>
          <Studio />
        </Suspense>
        <Header />
        <Status />
        <Loading />
        <div className="stage-foot">
          <SpecCard />
          <Dock />
        </div>
      </main>
      <ControlPanel />
      {dialog === 'gallery' && (
        <Suspense>
          <Gallery />
        </Suspense>
      )}
      {dialog === 'credits' && <Credits />}
    </div>
  )
}

function Loading() {
  const loading = useStudio((s) => s.loading)
  const failed = useStudio((s) => s.loadError)
  const started = useStudio((s) => s.started)
  const select = useStudio((s) => s.selectRobot)
  if (failed) {
    return (
      <div className="loading" role="alert">
        <p>The {catalog[failed].name} model did not load. Check your connection.</p>
        <button className="button" onClick={() => void select(failed)}>
          Try again
        </button>
      </div>
    )
  }
  if (!loading) return null
  return (
    <div className={started ? 'loading loading-small' : 'loading'} role="status">
      <p>Loading {catalog[loading.id].name}</p>
      <div className="progress">
        <span style={{ transform: `scaleX(${Math.max(0.06, loading.progress)})` }} />
      </div>
    </div>
  )
}
