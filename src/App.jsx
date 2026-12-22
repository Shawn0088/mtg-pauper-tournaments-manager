import { useState, useEffect, lazy, Suspense } from 'react'
import FeedbackProvider from './components/FeedbackProvider'
import { ThemeToggle, PageLoader } from './components/ui'

const PlayerView = lazy(() => import('./components/PlayerView'))
const PublicStatsView = lazy(() => import('./components/PublicStatsView'))
const TournamentTab = lazy(() => import('./components/TournamentTab'))
const TimerTab = lazy(() => import('./components/TimerTab'))
const StandingsTab = lazy(() => import('./components/StandingsTab'))
const DatabaseTab = lazy(() => import('./components/DatabaseTab'))

const PASSWORD = import.meta.env.VITE_ADMIN_PASSWORD || 'changeme'

export default function App() {
  return (
    <FeedbackProvider>
      <AppRoutes />
    </FeedbackProvider>
  )
}

function AppRoutes() {
  const [tab, setTab] = useState('tournament')
  const [hash, setHash] = useState(window.location.hash)
  const [authed, setAuthed] = useState(() => sessionStorage.getItem('mtg_auth') === 'true')
  const [pwInput, setPwInput] = useState('')
  const [pwError, setPwError] = useState(false)

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const attemptLogin = () => {
    if (pwInput === PASSWORD) {
      sessionStorage.setItem('mtg_auth', 'true')
      setAuthed(true)
      setPwError(false)
    } else {
      setPwError(true)
      setPwInput('')
    }
  }

  if (hash === '#/play') {
    return (
      <Suspense fallback={<PageLoader text="Caricamento torneo live..." />}>
        <PlayerView />
      </Suspense>
    )
  }

  if (hash === '#/stats') {
    return (
      <Suspense fallback={<PageLoader text="Caricamento statistiche..." />}>
        <PublicStatsView />
      </Suspense>
    )
  }

  if (!authed) {
    return (
      <div className="login-page">
        <div className="login-card">
          <ThemeToggle className="login-theme-btn" />
          <div style={{ fontSize: 28, marginBottom: 6 }}>🛡️</div>
          <h1 style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>MTG Pauper</h1>
          <div className="card-desc" style={{ marginBottom: 22 }}>
            Area riservata — inserisci la password per accedere.
          </div>
          <input
            type="password"
            className={`input ${pwError ? 'input--error' : ''}`}
            placeholder="Password"
            value={pwInput}
            onChange={e => {
              setPwInput(e.target.value)
              setPwError(false)
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') attemptLogin()
            }}
            autoFocus
            style={{ width: '100%', fontSize: 15, marginBottom: 8 }}
          />
          {pwError && (
            <div style={{ fontSize: 12, color: 'var(--danger-text)', marginBottom: 8 }}>
              Password errata.
            </div>
          )}
          <button
            type="button"
            onClick={attemptLogin}
            className="btn btn--primary"
            style={{ width: '100%', padding: '10px', fontSize: 14 }}
          >
            Accedi
          </button>

          <div className="login-divider">
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginBottom: 8 }}>
              Pagine pubbliche
            </div>
            <div className="public-links">
              <a href="#/play" className="public-pill-link public-pill-link--primary">
                ⚔️ Torneo live
              </a>
              <a href="#/stats" className="public-pill-link public-pill-link--success">
                📊 Statistiche &amp; Matrix
              </a>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const tabs = [
    { id: 'tournament', label: 'Torneo', icon: '⚔️' },
    { id: 'timer', label: 'Timer', icon: '⏱️' },
    { id: 'standings', label: 'Rank', icon: '🏆' },
    { id: 'database', label: 'Stats', icon: '📊' },
  ]

  return (
    <div className="page">
      <div className="app-shell app-shell--admin">
        <header className="admin-header">
          <h2 className="admin-title">🛡️ MTG Pauper — Gestore Tornei</h2>
          <div className="admin-header-actions">
            <ThemeToggle />
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={() => {
                sessionStorage.removeItem('mtg_auth')
                setAuthed(false)
              }}
            >
              Esci
            </button>
          </div>
        </header>

        <nav className="nav-tabs" aria-label="Pannello amministrazione">
          {tabs.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`nav-tab ${tab === t.id ? 'is-active' : ''}`}
            >
              <span className="nav-tab-icon">{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <Suspense fallback={<PageLoader />}>
          {tab === 'tournament' && <TournamentTab />}
          {tab === 'timer' && <TimerTab />}
          {tab === 'standings' && <StandingsTab />}
          {tab === 'database' && <DatabaseTab />}
        </Suspense>
      </div>
    </div>
  )
}
