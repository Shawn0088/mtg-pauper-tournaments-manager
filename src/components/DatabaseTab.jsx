import { useState, useEffect } from 'react'
import { supabase } from '../supabase'
import { getWeekStart } from '../swiss'
import { useFeedback } from '../hooks/useFeedback'
import { useAutocompleteData } from '../hooks/useAutocompleteData'
import { Card, Row, Btn, Empty, SuggestionLists } from './ui'

export default function DatabaseTab() {
  const { showToast, confirmDialog } = useFeedback()
  const { playerSuggestions, deckSuggestions } = useAutocompleteData()

  const [seasons, setSeasons] = useState([])
  const [seasonName, setSeasonName] = useState('')
  const [seasonStart, setSeasonStart] = useState('')
  const [seasonEnd, setSeasonEnd] = useState('')
  const [deckStats, setDeckStats] = useState([])
  const [history, setHistory] = useState([])
  const [counts, setCounts] = useState({ tournaments: 0, players: 0, decks: 0 })
  const [showLegacy, setShowLegacy] = useState(false)

  const [legacyEntries, setLegacyEntries] = useState([])
  const [formPlayer, setFormPlayer] = useState('')
  const [formDate, setFormDate] = useState('')
  const [formPts, setFormPts] = useState('')
  const [formWins, setFormWins] = useState('')
  const [formLosses, setFormLosses] = useState('')
  const [formDraws, setFormDraws] = useState('')
  const [formDeck, setFormDeck] = useState('')

  const [deckFilter, setDeckFilter] = useState('top')
  const [renamingDeck, setRenamingDeck] = useState(null)
  const [renameValue, setRenameValue] = useState('')

  const [playerStats, setPlayerStats] = useState([])
  const [renamingPlayer, setRenamingPlayer] = useState(null)
  const [renamePlayerValue, setRenamePlayerValue] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function loadAll() {
      const [tRes, lRes, legRes, sRes] = await Promise.all([
        supabase.from('tournaments').select('*').eq('finished', true).order('created_at', { ascending: false }),
        supabase.from('leaderboard').select('*'),
        supabase.from('leaderboard').select('*').is('tournament_id', null).order('week_start', { ascending: false }),
        supabase.from('seasons').select('*').order('start_date', { ascending: false }),
      ])

      if (cancelled) return

      const finishedList = tRes.data || []
      setHistory(finishedList)
      setLegacyEntries(legRes.data || [])
      setSeasons(sRes.data || [])

      const lbData = lRes.data || []
      const players = new Set(lbData.map(r => r.player_name)).size
      const deckMap = {}
      const playerMap = {}

      lbData.forEach(r => {
        if (!deckMap[r.deck]) deckMap[r.deck] = { deck: r.deck, games: 0, wins: 0 }
        deckMap[r.deck].games += r.wins + r.losses + r.draws
        deckMap[r.deck].wins += r.wins

        if (!playerMap[r.player_name]) {
          playerMap[r.player_name] = {
            name: r.player_name,
            games: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            pts: 0,
            tournaments: 0,
          }
        }
        playerMap[r.player_name].games += r.wins + r.losses + r.draws
        playerMap[r.player_name].wins += r.wins
        playerMap[r.player_name].losses += r.losses
        playerMap[r.player_name].draws += r.draws
        playerMap[r.player_name].pts += r.pts
        playerMap[r.player_name].tournaments += 1
      })

      setDeckStats(Object.values(deckMap).sort((a, b) => b.games - a.games))
      setPlayerStats(
        Object.values(playerMap).sort((a, b) => {
          if (b.games !== a.games) return b.games - a.games
          const wrA = a.games > 0 ? a.wins / a.games : 0
          const wrB = b.games > 0 ? b.wins / b.games : 0
          return wrB - wrA
        })
      )
      setCounts({
        tournaments: finishedList.length,
        players,
        decks: Object.keys(deckMap).length,
      })
    }

    loadAll()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const refresh = () => setReloadKey(k => k + 1)

  const addSeason = async () => {
    if (!seasonName.trim() || !seasonStart || !seasonEnd) return
    const { error } = await supabase.from('seasons').insert({
      name: seasonName.trim(),
      start_date: seasonStart,
      end_date: seasonEnd,
      active: false,
    })
    if (error) {
      showToast('Errore durante il salvataggio della stagione', 'error')
      return
    }
    setSeasonName('')
    setSeasonStart('')
    setSeasonEnd('')
    refresh()
    showToast('Stagione aggiunta', 'success')
  }

  const setActiveSeason = async id => {
    await supabase.from('seasons').update({ active: false }).neq('id', id)
    await supabase.from('seasons').update({ active: true }).eq('id', id)
    refresh()
    showToast('Stagione attiva aggiornata', 'success')
  }

  const deleteSeason = async id => {
    const ok = await confirmDialog({
      title: 'Elimina stagione',
      message: 'Eliminare questa stagione? I tornei e i punteggi NON vengono cancellati.',
      confirmLabel: 'Elimina',
      danger: true,
    })
    if (!ok) return
    await supabase.from('seasons').delete().eq('id', id)
    refresh()
    showToast('Stagione eliminata', 'info')
  }

  const startRename = deckName => {
    setRenamingDeck(deckName)
    setRenameValue(deckName)
  }

  const confirmRename = async () => {
    const oldName = renamingDeck
    const newName = renameValue.trim()
    if (!newName || newName === oldName) {
      setRenamingDeck(null)
      return
    }
    const ok = await confirmDialog({
      title: 'Rinomina mazzo',
      message: `Rinominare "${oldName}" in "${newName}" in tutto lo storico? Se "${newName}" esiste già, le statistiche verranno unite.`,
      confirmLabel: 'Rinomina',
    })
    if (!ok) {
      setRenamingDeck(null)
      return
    }
    await supabase.from('leaderboard').update({ deck: newName }).eq('deck', oldName)
    await supabase.from('entries').update({ deck: newName }).eq('deck', oldName)
    setRenamingDeck(null)
    refresh()
    showToast(`Mazzo rinominato in "${newName}"`, 'success')
  }

  const startRenamePlayer = name => {
    setRenamingPlayer(name)
    setRenamePlayerValue(name)
  }

  const confirmRenamePlayer = async () => {
    const oldName = renamingPlayer
    const newName = renamePlayerValue.trim()
    if (!newName || newName === oldName) {
      setRenamingPlayer(null)
      return
    }
    const ok = await confirmDialog({
      title: 'Rinomina giocatore',
      message: `Rinominare "${oldName}" in "${newName}" in tutta la classifica e lo storico dei tornei? Se "${newName}" esiste già, le statistiche verranno unite.`,
      confirmLabel: 'Rinomina',
    })
    if (!ok) {
      setRenamingPlayer(null)
      return
    }
    await supabase.from('leaderboard').update({ player_name: newName }).eq('player_name', oldName)
    await supabase.from('entries').update({ player_name: newName }).eq('player_name', oldName)
    await supabase.from('results').update({ p1: newName }).eq('p1', oldName)
    await supabase.from('results').update({ p2: newName }).eq('p2', oldName)
    setRenamingPlayer(null)
    refresh()
    showToast(`Giocatore rinominato in "${newName}"`, 'success')
  }

  const exportAll = async () => {
    try {
      const [t, e, r, l, s] = await Promise.all([
        supabase.from('tournaments').select('*').order('created_at'),
        supabase.from('entries').select('*'),
        supabase.from('results').select('*'),
        supabase.from('leaderboard').select('*'),
        supabase.from('seasons').select('*').order('start_date'),
      ])
      const backup = {
        exportedAt: new Date().toISOString(),
        tournaments: t.data || [],
        entries: e.data || [],
        results: r.data || [],
        leaderboard: l.data || [],
        seasons: s.data || [],
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `mtg-pauper-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      showToast('Backup esportato con successo!', 'success')
    } catch (err) {
      console.error('exportAll:', err)
      showToast('Errore durante l\'esportazione del backup', 'error')
    }
  }

  const importAll = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const ok = await confirmDialog({
      title: 'Importa backup JSON',
      message:
        'Importare questo backup? I dati esistenti NON vengono cancellati — le righe del backup vengono aggiunte/aggiornate. Se vuoi sovrascrivere tutto, cancella prima i dati da Supabase.',
      confirmLabel: 'Importa',
    })
    if (!ok) return

    try {
      const text = await file.text()
      const backup = JSON.parse(text)

      if (backup.tournaments?.length) {
        const { error } = await supabase.from('tournaments').upsert(backup.tournaments, { onConflict: 'id' })
        if (error) throw error
      }
      if (backup.entries?.length) {
        const { error } = await supabase.from('entries').upsert(backup.entries, { onConflict: 'id' })
        if (error) throw error
      }
      if (backup.results?.length) {
        const { error } = await supabase.from('results').upsert(backup.results, { onConflict: 'id' })
        if (error) throw error
      }
      if (backup.leaderboard?.length) {
        const { error } = await supabase.from('leaderboard').upsert(backup.leaderboard, { onConflict: 'id' })
        if (error) throw error
      }
      if (backup.seasons?.length) {
        const { error } = await supabase.from('seasons').upsert(backup.seasons, { onConflict: 'id' })
        if (error) throw error
      }

      refresh()
      showToast('Backup importato correttamente!', 'success')
    } catch (err) {
      console.error('importAll:', err)
      showToast('Errore durante l\'importazione del backup. Verifica il file JSON.', 'error')
    }
  }

  const addLegacy = async () => {
    if (!formPlayer.trim() || !formDate || formPts === '') return
    const { error } = await supabase.from('leaderboard').insert({
      player_name: formPlayer.trim(),
      week_start: getWeekStart(formDate),
      pts: parseInt(formPts, 10) || 0,
      wins: parseInt(formWins, 10) || 0,
      losses: parseInt(formLosses, 10) || 0,
      draws: parseInt(formDraws, 10) || 0,
      deck: formDeck.trim() || 'Unknown',
      tournament_id: null,
    })
    if (error) {
      showToast('Errore durante il salvataggio della voce storica', 'error')
      return
    }
    setFormPlayer('')
    setFormDate('')
    setFormPts('')
    setFormWins('')
    setFormLosses('')
    setFormDraws('')
    setFormDeck('')
    refresh()
    showToast('Punteggio storico aggiunto', 'success')
  }

  const deleteLegacy = async id => {
    await supabase.from('leaderboard').delete().eq('id', id)
    refresh()
    showToast('Voce storica rimossa', 'info')
  }

  const visibleDecks =
    deckFilter === 'low'
      ? deckStats.filter(d => d.games <= 4)
      : deckFilter === 'all'
        ? deckStats
        : deckStats.filter(d => d.games > 4)

  const statsUrl = `${window.location.origin}${window.location.pathname}#/stats`

  const handleCopyStatsUrl = async () => {
    try {
      await navigator.clipboard.writeText(statsUrl)
      showToast('Link statistiche copiato!', 'success')
    } catch {
      showToast('Impossibile copiare automaticamente il link', 'error')
    }
  }

  return (
    <div>
      <SuggestionLists
        players={playerSuggestions}
        decks={deckSuggestions}
        playerListId="legacy-player-list"
        deckListId="legacy-deck-list"
      />

      <Card title="Condividi statistiche pubbliche">
        <p className="card-desc">
          Pagina in sola lettura per i giocatori: classifica, statistiche mazzi e giocatori, storico tornei e Winrate Matrix (solo tornei conclusi).
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div className="qr-box">
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(statsUrl)}`}
              alt="QR Statistiche"
              width={140}
              height={140}
            />
          </div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <input
              readOnly
              className="input input--sm"
              value={statsUrl}
              onClick={e => e.target.select()}
              style={{ width: '100%' }}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <Btn sm onClick={handleCopyStatsUrl}>
                📋 Copia link
              </Btn>
              <a href="#/stats" target="_blank" rel="noreferrer" className="btn btn--sm btn--primary">
                ↗ Apri in una scheda
              </a>
            </div>
          </div>
        </div>
      </Card>

      <Card title="Statistiche globali">
        <div className="kpi-grid" style={{ marginBottom: 0 }}>
          {[
            ['Tornei', counts.tournaments],
            ['Giocatori', counts.players],
            ['Mazzi', counts.decks],
          ].map(([label, val]) => (
            <div key={label} className="kpi-card" style={{ background: 'var(--surface-subtle)', boxShadow: 'none' }}>
              <div className="kpi-value">{val}</div>
              <div className="kpi-label">{label}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Gestione stagioni">
        <p className="card-desc">
          Crea e gestisci le stagioni. La stagione &quot;attiva&quot; è quella mostrata di default nella tab Rank.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginBottom: 8 }}>
          <input
            className="input"
            placeholder="Nome stagione (es. Stagione 1)"
            value={seasonName}
            onChange={e => setSeasonName(e.target.value)}
          />
          <input
            className="input"
            type="date"
            value={seasonStart}
            onChange={e => setSeasonStart(e.target.value)}
          />
          <input
            className="input"
            type="date"
            value={seasonEnd}
            onChange={e => setSeasonEnd(e.target.value)}
          />
        </div>
        <Btn primary onClick={addSeason} style={{ width: '100%', marginBottom: 12 }}>
          Aggiungi stagione
        </Btn>

        {seasons.map(s => (
          <Row key={s.id}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {s.name}
                {s.active && <span className="badge badge--success">attiva</span>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {s.start_date} → {s.end_date}
              </div>
            </div>
            <Btn sm onClick={() => setActiveSeason(s.id)}>
              {s.active ? '✓ Attiva' : 'Imposta attiva'}
            </Btn>
            <Btn sm danger onClick={() => deleteSeason(s.id)} title="Elimina stagione">
              🗑
            </Btn>
          </Row>
        ))}
        {seasons.length === 0 && <Empty />}
      </Card>

      <Card title="Aggiungi punteggio storico">
        <p className="card-desc">
          Per inserire punteggi di tornei giocati prima di usare l&apos;app — verranno inclusi nella classifica stagionale.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 8 }}>
          <input
            className="input"
            list="legacy-player-list"
            placeholder="Nome giocatore"
            value={formPlayer}
            onChange={e => setFormPlayer(e.target.value)}
          />
          <input
            className="input"
            type="date"
            value={formDate}
            onChange={e => setFormDate(e.target.value)}
          />
          <input
            className="input"
            type="number"
            placeholder="Punti"
            value={formPts}
            onChange={e => setFormPts(e.target.value)}
          />
          <input
            className="input"
            list="legacy-deck-list"
            placeholder="Mazzo (opzionale)"
            value={formDeck}
            onChange={e => setFormDeck(e.target.value)}
          />
          <input
            className="input"
            type="number"
            placeholder="Vittorie"
            value={formWins}
            onChange={e => setFormWins(e.target.value)}
          />
          <input
            className="input"
            type="number"
            placeholder="Sconfitte"
            value={formLosses}
            onChange={e => setFormLosses(e.target.value)}
          />
          <input
            className="input"
            type="number"
            placeholder="Pareggi"
            value={formDraws}
            onChange={e => setFormDraws(e.target.value)}
          />
        </div>
        <Btn primary onClick={addLegacy} style={{ width: '100%' }}>
          Aggiungi
        </Btn>

        {legacyEntries.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <button
              type="button"
              className="collapse-trigger"
              onClick={() => setShowLegacy(s => !s)}
            >
              <span>Voci storiche inserite ({legacyEntries.length})</span>
              <span>{showLegacy ? '▲' : '▼'}</span>
            </button>
            {showLegacy && (
              <div style={{ marginTop: 8 }}>
                {legacyEntries.map(e => (
                  <Row key={e.id}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 500 }}>{e.player_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Sett. {e.week_start} · {e.pts}pt · {e.wins}W-{e.losses}L-{e.draws}D
                      </div>
                    </div>
                    <Btn sm danger onClick={() => deleteLegacy(e.id)}>
                      ✕
                    </Btn>
                  </Row>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card
        title="Winrate mazzi"
        extra={
          <select
            className="select select--sm"
            value={deckFilter}
            onChange={e => setDeckFilter(e.target.value)}
          >
            <option value="top">Più giocati (&gt;4 round)</option>
            <option value="low">Meno giocati (≤4 round)</option>
            <option value="all">Tutti</option>
          </select>
        }
      >
        {visibleDecks.length === 0 ? (
          <Empty />
        ) : (
          visibleDecks.slice(0, deckFilter === 'all' ? 100 : 10).map(d => {
            const pct = d.games > 0 ? (d.wins / d.games) * 100 : 0
            return (
              <Row key={d.deck}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {renamingDeck === d.deck ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input input--sm"
                        value={renameValue}
                        onChange={e => setRenameValue(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && confirmRename()}
                        autoFocus
                        style={{ flex: 1 }}
                      />
                      <Btn sm success onClick={confirmRename}>
                        ✓
                      </Btn>
                      <Btn sm onClick={() => setRenamingDeck(null)}>
                        ✕
                      </Btn>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontSize: 14, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 4 }}>
                        {d.deck}
                        <button
                          type="button"
                          className="icon-edit-btn"
                          onClick={() => startRename(d.deck)}
                          title="Rinomina mazzo"
                        >
                          ✎
                        </button>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{d.games} rounds</div>
                    </>
                  )}
                </div>
                <div style={{ textAlign: 'right', minWidth: 74 }}>
                  <div className="tabular" style={{ fontSize: 15, fontWeight: 600, color: 'var(--primary-accent)' }}>
                    {d.games > 0 ? `${pct.toFixed(0)}%` : '—'}
                  </div>
                  <div className="progress-track" style={{ marginTop: 4, width: 74 }}>
                    <div className="progress-fill" style={{ background: 'var(--primary-accent)', width: `${pct}%` }} />
                  </div>
                </div>
              </Row>
            )
          })
        )}
      </Card>

      <Card title="Statistiche giocatori">
        {playerStats.length === 0 ? (
          <Empty />
        ) : (
          playerStats.map(p => {
            const pct = p.games > 0 ? (p.wins / p.games) * 100 : 0
            return (
              <Row key={p.name}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {renamingPlayer === p.name ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input input--sm"
                        value={renamePlayerValue}
                        onChange={e => setRenamePlayerValue(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && confirmRenamePlayer()}
                        autoFocus
                        style={{ flex: 1 }}
                      />
                      <Btn sm success onClick={confirmRenamePlayer}>
                        ✓
                      </Btn>
                      <Btn sm onClick={() => setRenamingPlayer(null)}>
                        ✕
                      </Btn>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontSize: 14, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 4 }}>
                        {p.name}
                        <button
                          type="button"
                          className="icon-edit-btn"
                          onClick={() => startRenamePlayer(p.name)}
                          title="Rinomina giocatore"
                        >
                          ✎
                        </button>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {p.games} rounds · {p.tournaments} tornei · {p.pts}pt totali
                      </div>
                    </>
                  )}
                </div>
                <div style={{ textAlign: 'right', minWidth: 74 }}>
                  <div className="tabular" style={{ fontSize: 15, fontWeight: 600, color: 'var(--primary-accent)' }}>
                    {p.games > 0 ? `${pct.toFixed(0)}%` : '—'}
                  </div>
                  <div className="progress-track" style={{ marginTop: 4, width: 74 }}>
                    <div className="progress-fill" style={{ background: 'var(--primary-accent)', width: `${pct}%` }} />
                  </div>
                </div>
              </Row>
            )
          })
        )}
      </Card>

      <Card title="Storico tornei">
        {history.length === 0 ? (
          <Empty />
        ) : (
          history.slice(0, 8).map(t => (
            <Row key={t.id}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{t.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {t.date} · {t.rounds} round
                </div>
              </div>
            </Row>
          ))
        )}
      </Card>

      <Card title="Backup dati">
        <p className="card-desc">
          Esporta tutti i dati (tornei, iscrizioni, risultati, classifica e stagioni) in un file JSON da tenere offline.
          In caso di perdita del database, puoi reimportarlo qui.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn success onClick={exportAll}>
            ⬇ Esporta backup
          </Btn>
          <label className="file-btn">
            ⬆ Importa backup
            <input type="file" accept=".json" style={{ display: 'none' }} onChange={importAll} />
          </label>
        </div>
      </Card>
    </div>
  )
}
