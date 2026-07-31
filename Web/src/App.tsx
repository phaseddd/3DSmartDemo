import './App.css'
import { CampusCanvas } from './scene/CampusCanvas'

/**
 * GATE-P1 spike shell — replaces P0 empty panel with unique R3F CampusCanvas.
 * Offline Meshopt/KTX2 decoders; twinId select for TEST-BLD-01.
 */
function App() {
  return (
    <div className="app-shell app-shell--spike">
      <header className="app-header">
        <div className="app-brand">
          <span className="app-brand-mark" aria-hidden />
          <div>
            <h1>华辰智造智慧园区</h1>
            <p className="app-subtitle">
              Horizon Smart Industry Campus — P1 compatibility spike
            </p>
          </div>
        </div>
        <div className="app-header-meta">
          <span className="app-badge">GATE-P1</span>
          <span className="app-badge app-badge--muted">offline decoders</span>
        </div>
      </header>
      <main className="app-main app-main--canvas">
        <CampusCanvas />
      </main>
    </div>
  )
}

export default App
