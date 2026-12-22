import { useState, useEffect } from 'react'
import { useTimer } from '../hooks/useTimer'
import { useFeedback } from '../hooks/useFeedback'
import { useAutocompleteData } from '../hooks/useAutocompleteData'
import { supabase } from '../supabase'
import { fmt } from '../utils'
import { ThemeToggle, SuggestionLists } from './ui'

export default function PlayerView() {
  const { remaining, totalSec, running } = useTimer()
  const { showToast } = useFeedback()
  const { playerSuggestions, deckSuggestions } = useAutocompleteData()

  const [tournament, setTournament] = useState(null)
  const [results, setResults] = useState([])
  const [savedIds, setSavedIds] = useState(new Set())

  // Iscrizione
  const [playerName, setPlayerName] = useState('')
  const [playerDeck, setPlayerDeck] = useState('')
  const [registering, setRegistering] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [alreadyIn, setAlreadyIn] = useState(false)
  const [registerError, setRegisterError] = useState('')

  // Vista personale
  const [myName, setMyName] = useState(() => localStorage.getItem('mtg_my_name') || '')
  const [searchName, setSearchName] = useState('')

  useEffect(() => {
    let cancelled = false

    async function load() {
      const { data: tdata } = await supabase
        .from('tournaments')
        .select('*')
        .eq('finished', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (cancelled) return
      if (!tdata) {
        setTournament(null)
        setResults([])
        return
      }
      setTournament(tdata)

      if (tdata.rounds > 0) {
        const { data: rdata } = await supabase
          .from('results')
          .select('*')
          .eq('tournament_id', tdata.id)
          .eq('round', tdata.rounds)
        if (!cancelled) setResults(rdata || [])
      }
    }

    load()
    const interval = setInterval(load, 5000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  const handleRegister = async () => {
    if (!playerName.trim() || !tournament) return
    setRegistering(true)
    setRegisterError('')

    const { data: existing } = await supabase
      .from('entries')
      .select('id')
      .eq('tournament_id', tournament.id)
      .eq('player_name', playerName.trim())
      .maybeSingle()

    if (existing) {
      setAlreadyIn(true)
      setMyName(playerName.trim())
      localStorage.setItem('mtg_my_name', playerName.trim())
      setRegistering(false)
      return
    }

    const { error } = await supabase.from('entries').insert({
      tournament_id: tournament.id,
      player_name: playerName.trim(),
      deck: playerDeck.trim() || 'Unknown',
    })

    if (error) {
      setRegisterError("Errore durante l'iscrizione. Riprova.")
      setRegistering(false)
      return
    }

    setMyName(playerName.trim())
    localStorage.setItem('mtg_my_name', playerName.trim())
    setRegistered(true)
    setRegistering(false)
    showToast('Iscrizione confermata!', 'success')
  }

  const handleSubmit = async (id, s1, s2) => {
    await supabase.from('results').update({ s1, s2 }).eq('id', id)
    setResults(prev => prev.map(r => (r.id === id ? { ...r, s1, s2 } : r)))
    setSavedIds(prev => new Set([...prev, id]))
    setTimeout(
      () =>
        setSavedIds(prev => {
          const next = new Set(prev)
          next.delete(id)
          return next
        }),
      1500
    )
  }

  const pct = totalSec > 0 ? Math.max(0, remaining / totalSec) * 100 : 0
  const color =
    remaining <= 0
      ? 'var(--danger-accent)'
      : remaining < 600
        ? 'var(--warning)'
        : '#8f84f2'

  const activeName = myName || searchName
  const myPairing = activeName
    ? results.find(r => r.p1 === activeName || r.p2 === activeName)
    : null
  const myTableNum = myPairing ? results.indexOf(myPairing) + 1 : null

  return (
    <div className="page">
      <SuggestionLists
        players={playerSuggestions}
        decks={deckSuggestions}
        playerListId="play-player-list"
        deckListId="play-deck-list"
      />

      {/* Timer sticky in cima */}
      <div className="player-timer-bar">
        <div
          className="tabular"
          style={{
            fontSize: 'min(14vw, 54px)',
            fontWeight: 700,
            color,
            letterSpacing: -2,
            lineHeight: 1,
          }}
        >
          {fmt(remaining)}
        </div>
        <div
          style={{
            width: '90%',
            maxWidth: 400,
            height: 6,
            borderRadius: 999,
            background: '#222436',
            margin: '8px auto 0',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              borderRadius: 999,
              background: color,
              width: `${pct}%`,
              transition: 'width 1s linear',
            }}
          />
        </div>
        <div
          style={{
            fontSize: 12,
            marginTop: 8,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ color: running ? '#34d399' : '#9ca3af', fontWeight: 500 }}>
            {running ? '● In corso' : '⏸ In pausa'}
          </span>
          <a
            href="#/stats"
            style={{
              color: '#c9c3ff',
              textDecoration: 'none',
              fontWeight: 500,
            }}
          >
            📊 Statistiche &amp; Matrix
          </a>
          <ThemeToggle onDark />
        </div>
      </div>

      <div className="app-shell app-shell--narrow">
        {!tournament && (
          <div className="empty-state" style={{ padding: '44px 0' }}>
            Nessun torneo in corso.
          </div>
        )}

        {tournament && tournament.rounds === 0 && !registered && !alreadyIn && (
          <div className="card" style={{ padding: 20 }}>
            <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>{tournament.name}</div>
            <div className="card-desc" style={{ marginBottom: 18 }}>
              Il torneo non è ancora iniziato — iscriviti!
            </div>

            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                Il tuo nome
              </div>
              <input
                className="input"
                list="play-player-list"
                placeholder="Es. Mario"
                value={playerName}
                onChange={e => setPlayerName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleRegister()}
                style={{ width: '100%' }}
              />
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                Il tuo mazzo
              </div>
              <input
                className="input"
                list="play-deck-list"
                placeholder="Es. Affinity"
                value={playerDeck}
                onChange={e => setPlayerDeck(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleRegister()}
                style={{ width: '100%' }}
              />
              <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>
                Il mazzo non sarà visibile agli altri giocatori finché il torneo non è concluso.
              </div>
            </div>

            {registerError && (
              <div className="error-banner" style={{ padding: '8px 12px', marginBottom: 10 }}>
                {registerError}
              </div>
            )}

            <button
              type="button"
              onClick={handleRegister}
              disabled={registering || !playerName.trim()}
              className="btn btn--primary"
              style={{ width: '100%', padding: '12px', fontSize: 15 }}
            >
              {registering ? 'Iscrizione...' : 'Iscriviti al torneo'}
            </button>
          </div>
        )}

        {tournament && tournament.rounds === 0 && (registered || alreadyIn) && (
          <div className="card" style={{ padding: 24, textAlign: 'center' }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>
              {alreadyIn ? 'Sei già iscritto!' : 'Iscrizione confermata!'}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Ciao {myName}, sei iscritto a <b>{tournament.name}</b>.
              <br />
              Attendi l&apos;inizio del torneo.
            </div>
          </div>
        )}

        {tournament && tournament.rounds > 0 && (
          <>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12, fontWeight: 500 }}>
              {tournament.name} · Round {tournament.rounds}
            </div>

            {myPairing ? (
              <div className="player-table-hero">
                <div style={{ fontSize: 11, opacity: 0.78, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>
                  Il tuo tavolo
                </div>
                <div className="tabular" style={{ fontSize: 48, fontWeight: 700, marginBottom: 4 }}>
                  🪑 {myTableNum}
                </div>
                {myPairing.bye ? (
                  <div style={{ fontSize: 15 }}>Hai il BYE questo round — vittoria automatica 2-0!</div>
                ) : (
                  <div style={{ fontSize: 16, fontWeight: 600 }}>
                    {myPairing.p1 === activeName ? myPairing.p2 : myPairing.p1}
                  </div>
                )}
                {!myPairing.bye && (
                  <div style={{ fontSize: 12, opacity: 0.78, marginTop: 4 }}>
                    Tu sei {myPairing.p1 === activeName ? 'Giocatore 1' : 'Giocatore 2'}
                  </div>
                )}
              </div>
            ) : (
              <div className="card">
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
                  Cerca il tuo nome per vedere il tuo tavolo
                </div>
                <input
                  className="input"
                  placeholder="Il tuo nome..."
                  value={searchName}
                  onChange={e => setSearchName(e.target.value)}
                  style={{ width: '100%' }}
                />
                {searchName && !myPairing && (
                  <div style={{ fontSize: 12, color: 'var(--danger-text)', marginTop: 6 }}>
                    Nome non trovato nei pairing di questo round.
                  </div>
                )}
              </div>
            )}

            <div className="card-title" style={{ marginBottom: 8 }}>
              Tutti i tavoli
            </div>
            {results.length === 0 && (
              <div className="empty-state">In attesa dei pairing...</div>
            )}
            {results.map((p, idx) => {
              const isMine = p.p1 === activeName || p.p2 === activeName
              return (
                <div key={p.id} className={`player-match-card ${isMine ? 'is-mine' : ''}`}>
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginBottom: 6, fontWeight: 600 }}>
                    TAVOLO {idx + 1}
                  </div>
                  {p.bye ? (
                    <div style={{ textAlign: 'center', fontWeight: 600 }}>
                      {p.p1} — BYE (2-0)
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, fontWeight: 600 }}>
                        <span>{p.p1}</span>
                        <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>vs</span>
                        <span>{p.p2}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                        <ScoreSelect value={p.s1} onChange={v => handleSubmit(p.id, v, p.s2)} />
                        <span style={{ color: 'var(--text-subtle)' }}>—</span>
                        <ScoreSelect value={p.s2} onChange={v => handleSubmit(p.id, p.s1, v)} />
                      </div>
                      {savedIds.has(p.id) && (
                        <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--success-text)', marginTop: 8, fontWeight: 500 }}>
                          ✓ Salvato
                        </div>
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}

function ScoreSelect({ value, onChange }) {
  return (
    <select
      className="score-select"
      value={value}
      onChange={e => onChange(parseInt(e.target.value, 10))}
    >
      <option value={0}>0</option>
      <option value={1}>1</option>
      <option value={2}>2</option>
    </select>
  )
}
