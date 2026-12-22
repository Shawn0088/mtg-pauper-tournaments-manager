import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabase'
import {
  filterLeaderboardBySeason,
  filterTournamentsBySeason,
  calcSeasonStandings,
  calcDeckStats,
  buildMatchRecords,
  calcWinrateMatrix,
  calcPlayerStats,
  calcTournamentSummaries,
} from '../stats'
import { Bar } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from 'chart.js'

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip)

const PAGE_SIZE = 1000

async function fetchAll(table, modifier) {
  const rows = []
  let from = 0

  while (true) {
    let query = supabase.from(table).select('*').range(from, from + PAGE_SIZE - 1)
    if (modifier) {
      query = modifier(query)
    }
    const { data, error } = await query
    if (error) throw error
    if (!data || data.length === 0) break
    rows.push(...data)
    if (data.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }

  return rows
}

const fmtPct = value => (value === null || value === undefined || Number.isNaN(value) ? '—' : `${Math.round(value * 100)}%`)
const fmtRecord = (w, l, d, compact = false) => (compact && !d ? `${w}-${l}` : `${w}-${l}-${d}`)

function getBarColor(wr) {
  if (wr >= 0.55) return '#0F6E56'
  if (wr >= 0.45) return '#534AB7'
  if (wr >= 0.35) return '#BA7517'
  return '#E24B4A'
}

function getMatrixColors(wr) {
  if (wr === null || wr === undefined) return { bg: '#fafafa', color: '#bbb' }
  if (wr >= 0.65) return { bg: '#0F6E56', color: '#ffffff' }
  if (wr >= 0.55) return { bg: '#D1F0E5', color: '#085041' }
  if (wr >= 0.45) return { bg: '#ECEAFA', color: '#3C3489' }
  if (wr >= 0.35) return { bg: '#FFF0D6', color: '#8A5600' }
  return { bg: '#FBE3E2', color: '#A32D2D' }
}

function truncateLabel(text, max = 14) {
  if (!text) return ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export default function PublicStatsView() {
  const [raw, setRaw] = useState({
    seasons: [],
    tournaments: [],
    leaderboard: [],
    entries: [],
    results: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [subTab, setSubTab] = useState('overview')
  const [selectedSeasonId, setSelectedSeasonId] = useState('')
  const [weekFilter, setWeekFilter] = useState('all')

  // Panoramica
  const [expandedTournamentId, setExpandedTournamentId] = useState(null)

  // Mazzi
  const [deckSearch, setDeckSearch] = useState('')
  const [deckRoundFilter, setDeckRoundFilter] = useState('all')
  const [deckSort, setDeckSort] = useState('games')
  const [showUnknownDecks, setShowUnknownDecks] = useState(false)
  const [expandedDeck, setExpandedDeck] = useState(null)

  // Matrix
  const [matrixMaxDecks, setMatrixMaxDecks] = useState(12)
  const [matrixMinMatches, setMatrixMinMatches] = useState(1)
  const [matrixIncludeUnknown, setMatrixIncludeUnknown] = useState(false)
  const [highlightDeck, setHighlightDeck] = useState('')
  const [selectedCell, setSelectedCell] = useState(null)

  // Giocatori
  const [playerSearch, setPlayerSearch] = useState('')
  const [playerRoundFilter, setPlayerRoundFilter] = useState('all')
  const [playerSort, setPlayerSort] = useState('games')
  const [expandedPlayer, setExpandedPlayer] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const [seasons, tournaments, leaderboard, entries, results] = await Promise.all([
          fetchAll('seasons', q => q.order('start_date', { ascending: false })),
          fetchAll('tournaments', q => q.eq('finished', true).order('date', { ascending: false })),
          fetchAll('leaderboard'),
          fetchAll('entries'),
          fetchAll('results'),
        ])

        if (!cancelled) {
          setRaw({ seasons, tournaments, leaderboard, entries, results })
          setError('')
          setLoading(false)
        }
      } catch (err) {
        if (!cancelled) {
          console.error('PublicStatsView load:', err)
          setError('Impossibile caricare le statistiche in questo momento. Riprova tra poco.')
          setLoading(false)
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [])

  const selectedSeason = useMemo(
    () => raw.seasons.find(s => String(s.id) === String(selectedSeasonId)) || null,
    [raw.seasons, selectedSeasonId]
  )

  const filteredLeaderboard = useMemo(
    () => filterLeaderboardBySeason(raw.leaderboard, selectedSeason),
    [raw.leaderboard, selectedSeason]
  )

  const filteredTournaments = useMemo(
    () => filterTournamentsBySeason(raw.tournaments, selectedSeason),
    [raw.tournaments, selectedSeason]
  )

  const tournamentsById = useMemo(() => {
    const map = new Map()
    raw.tournaments.forEach(t => {
      if (t && t.finished === true) map.set(t.id, t)
    })
    return map
  }, [raw.tournaments])

  const matchRecords = useMemo(
    () => buildMatchRecords(filteredTournaments, raw.entries, raw.results),
    [filteredTournaments, raw.entries, raw.results]
  )

  const { standings, weeks, weeklyBestRows } = useMemo(
    () => calcSeasonStandings(filteredLeaderboard),
    [filteredLeaderboard]
  )

  const effectiveWeekFilter = weeks.includes(weekFilter) ? weekFilter : 'all'

  const weekData = useMemo(() => {
    if (effectiveWeekFilter === 'all') return []
    return weeklyBestRows
      .filter(r => r.week_start === effectiveWeekFilter)
      .sort((a, b) => (Number(b.pts) || 0) - (Number(a.pts) || 0) || a.player_name.localeCompare(b.player_name))
  }, [effectiveWeekFilter, weeklyBestRows])

  const deckStats = useMemo(() => calcDeckStats(filteredLeaderboard), [filteredLeaderboard])

  const knownDecks = useMemo(
    () => deckStats.filter(d => d.deck !== 'Unknown'),
    [deckStats]
  )

  const fullDeckMatchups = useMemo(
    () =>
      calcWinrateMatrix(matchRecords, {
        includeUnknown: showUnknownDecks,
        maxDecks: 0,
        minMatches: 1,
      }).deckMatchups,
    [matchRecords, showUnknownDecks]
  )

  const matrixData = useMemo(
    () =>
      calcWinrateMatrix(matchRecords, {
        includeUnknown: matrixIncludeUnknown,
        maxDecks: matrixMaxDecks,
        minMatches: matrixMinMatches,
      }),
    [matchRecords, matrixIncludeUnknown, matrixMaxDecks, matrixMinMatches]
  )

  const activeHighlightDeck = matrixData.decks.includes(highlightDeck) ? highlightDeck : ''

  const activeSelectedCell = useMemo(() => {
    if (!selectedCell) return null
    const { rowDeck, colDeck } = selectedCell
    const cell = matrixData.cells[rowDeck]?.[colDeck]
    if (!cell || cell.total === 0) return null
    return { rowDeck, colDeck, cell }
  }, [selectedCell, matrixData])

  const playerStats = useMemo(
    () => calcPlayerStats(filteredLeaderboard, matchRecords, tournamentsById),
    [filteredLeaderboard, matchRecords, tournamentsById]
  )

  const tournamentSummaries = useMemo(
    () => calcTournamentSummaries(filteredTournaments, filteredLeaderboard),
    [filteredTournaments, filteredLeaderboard]
  )

  const visibleDecks = useMemo(() => {
    const q = deckSearch.trim().toLowerCase()
    const list = deckStats.filter(d => {
      if (!showUnknownDecks && d.deck === 'Unknown') return false
      if (q && !d.deck.toLowerCase().includes(q)) return false
      if (deckRoundFilter === 'gt4' && d.games <= 4) return false
      if (deckRoundFilter === 'gte10' && d.games < 10) return false
      if (deckRoundFilter === 'lte4' && d.games > 4) return false
      return true
    })

    return list.slice().sort((a, b) => {
      if (deckSort === 'winrate') return b.winrate - a.winrate || b.games - a.games || a.deck.localeCompare(b.deck)
      if (deckSort === 'wins') return b.wins - a.wins || b.winrate - a.winrate || a.deck.localeCompare(b.deck)
      return b.games - a.games || b.entries - a.entries || b.winrate - a.winrate
    })
  }, [deckStats, showUnknownDecks, deckSearch, deckRoundFilter, deckSort])

  const visiblePlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase()
    const list = playerStats.filter(p => {
      if (q && !p.name.toLowerCase().includes(q) && !p.mainDeck.toLowerCase().includes(q)) return false
      if (playerRoundFilter === 'gt4' && p.games <= 4) return false
      if (playerRoundFilter === 'gte10' && p.games < 10) return false
      return true
    })

    return list.slice().sort((a, b) => {
      if (playerSort === 'winrate') return b.winrate - a.winrate || b.games - a.games
      if (playerSort === 'pts') return b.pts - a.pts || b.winrate - a.winrate
      if (playerSort === 'avgPts') return b.avgPts - a.avgPts || b.tournaments - a.tournaments
      if (playerSort === 'tournaments') return b.tournaments - a.tournaments || b.pts - a.pts
      return b.games - a.games || b.winrate - a.winrate
    })
  }, [playerStats, playerSearch, playerRoundFilter, playerSort])

  const top5Players = standings.slice(0, 5)
  const top8Decks = knownDecks.slice(0, 8)
  const totalKnownDeckEntries = deckStats.reduce((sum, d) => sum + d.entries, 0)

  const navTabs = [
    { id: 'overview', label: 'Panoramica', icon: '🏆' },
    { id: 'decks', label: 'Mazzi', icon: '🃏' },
    { id: 'matrix', label: 'Matrix', icon: '🔥' },
    { id: 'players', label: 'Giocatori', icon: '👤' },
  ]

  const controlInputStyle = {
    padding: '7px 10px',
    borderRadius: 8,
    border: '0.5px solid #ccc',
    fontSize: 13,
    background: 'white',
    color: '#1a1a1a',
    boxSizing: 'border-box',
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f5f5f5', color: '#1a1a1a', fontFamily: 'system-ui', textAlign: 'left' }}>
      {/* Header scuro in stile PlayerView */}
      <header style={{ background: '#0e0e16', color: 'white', padding: '14px 16px' }}>
        <div
          style={{
            maxWidth: 960,
            margin: '0 auto',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: -0.2 }}>📊 MTG Pauper — Statistiche</div>
            <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>
              Modalità sola lettura · Solo tornei conclusi per i mazzi
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label="Filtra per stagione"
              value={selectedSeasonId}
              onChange={e => {
                setSelectedSeasonId(e.target.value)
                setWeekFilter('all')
              }}
              style={{
                padding: '7px 10px',
                borderRadius: 8,
                border: '1px solid #333447',
                background: '#1b1c29',
                color: 'white',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              <option value="">Tutte le stagioni</option>
              {raw.seasons.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.active ? ' (in corso)' : ''}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                window.location.hash = '#/play'
              }}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                border: '1px solid #534AB7',
                background: '#3C3489',
                color: 'white',
                fontSize: 12,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              ⚔️ Torneo live
            </button>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 960, margin: '0 auto', padding: 14 }}>
        {/* Season info ribbon */}
        {selectedSeason && (
          <div
            style={{
              background: '#ECEAFA',
              color: '#3C3489',
              borderRadius: 10,
              padding: '8px 12px',
              marginBottom: 12,
              fontSize: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            <span>
              <b>{selectedSeason.name}</b> · {selectedSeason.start_date} → {selectedSeason.end_date}
              {selectedSeason.active && (
                <span
                  style={{
                    marginLeft: 8,
                    fontSize: 10,
                    padding: '2px 6px',
                    borderRadius: 6,
                    background: '#D1F0E5',
                    color: '#085041',
                  }}
                >
                  in corso
                </span>
              )}
            </span>
            <button
              onClick={() => {
                setSelectedSeasonId('')
                setWeekFilter('all')
              }}
              style={{ border: 'none', background: 'none', color: '#3C3489', fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
            >
              Mostra tutto
            </button>
          </div>
        )}

        {/* Navigation tabs */}
        <nav
          style={{
            display: 'flex',
            gap: 6,
            marginBottom: 16,
            background: 'white',
            borderRadius: 12,
            padding: 6,
            border: '0.5px solid #e0e0e0',
          }}
        >
          {navTabs.map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              style={{
                flex: 1,
                padding: '9px 6px',
                border: 'none',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: subTab === t.id ? 600 : 500,
                cursor: 'pointer',
                background: subTab === t.id ? '#ECEAFA' : 'transparent',
                color: subTab === t.id ? '#3C3489' : '#666',
              }}
            >
              <span style={{ fontSize: 15 }}>{t.icon}</span>
              <br />
              {t.label}
            </button>
          ))}
        </nav>

        {loading && (
          <StatsCard>
            <div style={{ textAlign: 'center', padding: '36px 0', color: '#666', fontSize: 14 }}>
              Caricamento statistiche...
            </div>
          </StatsCard>
        )}

        {!loading && error && (
          <div
            style={{
              background: '#FBE3E2',
              color: '#A32D2D',
              border: '0.5px solid #E24B4A',
              borderRadius: 12,
              padding: 16,
              fontSize: 13,
              marginBottom: 12,
            }}
          >
            {error}
          </div>
        )}

        {!loading && !error && subTab === 'overview' && (
          <div>
            {/* KPI Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: 10,
                marginBottom: 12,
              }}
            >
              {[
                { label: 'Tornei conclusi', value: filteredTournaments.length },
                { label: 'Match registrati', value: matchRecords.length },
                { label: 'Giocatori', value: playerStats.length },
                { label: 'Mazzi unici', value: knownDecks.length },
              ].map(kpi => (
                <div
                  key={kpi.label}
                  style={{
                    background: 'white',
                    borderRadius: 12,
                    border: '0.5px solid #e0e0e0',
                    padding: '14px 12px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 26, fontWeight: 600, color: '#3C3489', fontVariantNumeric: 'tabular-nums' }}>
                    {kpi.value}
                  </div>
                  <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>{kpi.label}</div>
                </div>
              ))}
            </div>

            {/* Classifica */}
            <StatsCard
              title="Classifica"
              extra={
                <select
                  aria-label="Filtra settimana"
                  value={effectiveWeekFilter}
                  onChange={e => setWeekFilter(e.target.value)}
                  style={{ ...controlInputStyle, fontSize: 12, padding: '4px 8px' }}
                >
                  <option value="all">Stagione / Totale</option>
                  {weeks.map(w => (
                    <option key={w} value={w}>
                      Sett. {w}
                    </option>
                  ))}
                </select>
              }
            >
              {effectiveWeekFilter === 'all' ? (
                <>
                  <div style={{ fontSize: 11, color: '#777', marginBottom: 8 }}>
                    Se vengono giocati più tornei nella stessa settimana, conta solo il miglior punteggio settimanale per giocatore.
                  </div>
                  {standings.length === 0 ? (
                    <EmptyState />
                  ) : (
                    standings.map((p, i) => (
                      <StatsRow key={p.name}>
                        <span style={{ minWidth: 26, textAlign: 'center', color: i < 3 ? '#BA7517' : '#666', fontSize: 13 }}>
                          {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}
                        </span>
                        <span style={{ flex: 1, fontWeight: 500, fontSize: 14 }}>{p.name}</span>
                        <span style={{ fontSize: 11, color: '#777', whiteSpace: 'nowrap' }}>
                          {p.avgPts.toFixed(1)} pt/torneo
                        </span>
                        <span style={{ fontSize: 11, color: '#666', whiteSpace: 'nowrap' }}>
                          {p.count} sett.
                        </span>
                        <span style={{ minWidth: 46, textAlign: 'right', color: '#534AB7', fontWeight: 600, fontSize: 14 }}>
                          {p.total}pt
                        </span>
                      </StatsRow>
                    ))
                  )}
                </>
              ) : weekData.length === 0 ? (
                <EmptyState />
              ) : (
                weekData.map((p, i) => (
                  <StatsRow key={p.id || `${p.player_name}-${p.week_start}`}>
                    <span style={{ minWidth: 26, textAlign: 'center', color: '#666', fontSize: 13 }}>{i + 1}</span>
                    <span style={{ flex: 1, fontWeight: 500, fontSize: 14 }}>{p.player_name}</span>
                    <span
                      style={{
                        fontSize: 11,
                        padding: '2px 8px',
                        borderRadius: 6,
                        background: '#f0f0f0',
                        color: '#444',
                      }}
                    >
                      {p.deck || 'Unknown'}
                    </span>
                    <span style={{ fontSize: 11, color: '#777' }}>
                      {fmtRecord(Number(p.wins) || 0, Number(p.losses) || 0, Number(p.draws) || 0)}
                    </span>
                    <span style={{ minWidth: 42, textAlign: 'right', color: '#534AB7', fontWeight: 600 }}>
                      {p.pts}pt
                    </span>
                  </StatsRow>
                ))
              )}
            </StatsCard>

            {/* Charts side-by-side on wider screens */}
            {(top5Players.length > 0 || top8Decks.length > 0) && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                  gap: 12,
                }}
              >
                {top5Players.length > 0 && (
                  <StatsCard title="Top 5 — Punti">
                    <div style={{ height: 220 }}>
                      <Bar
                        data={{
                          labels: top5Players.map(p => p.name),
                          datasets: [
                            {
                              label: 'Punti',
                              data: top5Players.map(p => p.total),
                              backgroundColor: '#534AB7',
                              borderRadius: 6,
                            },
                          ],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          plugins: { legend: { display: false } },
                          scales: { y: { beginAtZero: true } },
                        }}
                      />
                    </div>
                  </StatsCard>
                )}

                {top8Decks.length > 0 && (
                  <StatsCard title="Metagame — Top 8 Mazzi">
                    <div style={{ height: Math.max(220, top8Decks.length * 28) }}>
                      <Bar
                        data={{
                          labels: top8Decks.map(d => truncateLabel(d.deck, 18)),
                          datasets: [
                            {
                              label: 'Metashare %',
                              data: top8Decks.map(d =>
                                totalKnownDeckEntries > 0
                                  ? Number(((d.entries / totalKnownDeckEntries) * 100).toFixed(1))
                                  : 0
                              ),
                              backgroundColor: '#0F6E56',
                              borderRadius: 6,
                            },
                          ],
                        }}
                        options={{
                          indexAxis: 'y',
                          responsive: true,
                          maintainAspectRatio: false,
                          plugins: {
                            legend: { display: false },
                            tooltip: {
                              callbacks: {
                                label: ctx => {
                                  const deck = top8Decks[ctx.dataIndex]
                                  return ` ${ctx.parsed.x}% (${deck.entries} liste)`
                                },
                              },
                            },
                          },
                          scales: {
                            x: {
                              beginAtZero: true,
                              ticks: { callback: v => `${v}%` },
                            },
                          },
                        }}
                      />
                    </div>
                  </StatsCard>
                )}
              </div>
            )}

            {/* Storico tornei conclusi */}
            <StatsCard title={`Storico tornei conclusi (${tournamentSummaries.length})`}>
              {tournamentSummaries.length === 0 ? (
                <EmptyState text="Nessun torneo concluso in questo periodo." />
              ) : (
                tournamentSummaries.map(t => {
                  const isOpen = expandedTournamentId === t.id
                  return (
                    <div key={t.id} style={{ borderBottom: '0.5px solid #f0f0f0' }}>
                      <button
                        onClick={() => setExpandedTournamentId(isOpen ? null : t.id)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '10px 4px',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          textAlign: 'left',
                          color: '#1a1a1a',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 160 }}>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{t.name}</div>
                          <div style={{ fontSize: 12, color: '#666' }}>
                            {t.date} · {t.rounds} round · {t.playersCount} giocatori
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {t.winner && (
                            <span
                              style={{
                                fontSize: 11,
                                padding: '3px 8px',
                                borderRadius: 999,
                                background: '#FFF0D6',
                                color: '#8A5600',
                                fontWeight: 500,
                              }}
                            >
                              🥇 {t.winner.player_name} ({t.winner.deck || 'Unknown'})
                            </span>
                          )}
                          <span style={{ fontSize: 11, color: '#999' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div style={{ padding: '0 6px 12px', overflowX: 'auto' }}>
                          {t.standings.length === 0 ? (
                            <div style={{ fontSize: 12, color: '#999', padding: '6px 0' }}>
                              Classifica non disponibile per questo torneo.
                            </div>
                          ) : (
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                              <thead>
                                <tr style={{ color: '#666', borderBottom: '1px solid #e5e5e5' }}>
                                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>#</th>
                                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Giocatore</th>
                                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Mazzo</th>
                                  <th style={{ textAlign: 'center', padding: '6px 4px' }}>W-L-D</th>
                                  <th style={{ textAlign: 'right', padding: '6px 4px' }}>Punti</th>
                                </tr>
                              </thead>
                              <tbody>
                                {t.standings.map((row, idx) => (
                                  <tr key={row.id || `${row.player_name}-${idx}`} style={{ borderBottom: '0.5px solid #f2f2f2' }}>
                                    <td style={{ padding: '6px 4px', color: idx < 3 ? '#BA7517' : '#666' }}>{idx + 1}</td>
                                    <td style={{ padding: '6px 4px', fontWeight: 500 }}>{row.player_name}</td>
                                    <td style={{ padding: '6px 4px', color: '#555' }}>{row.deck || 'Unknown'}</td>
                                    <td style={{ padding: '6px 4px', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                                      {fmtRecord(Number(row.wins) || 0, Number(row.losses) || 0, Number(row.draws) || 0)}
                                    </td>
                                    <td style={{ padding: '6px 4px', textAlign: 'right', fontWeight: 600, color: '#534AB7' }}>
                                      {row.pts}pt
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </StatsCard>
          </div>
        )}

        {!loading && !error && subTab === 'decks' && (
          <div>
            <StatsCard title="Filtri mazzi">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <input
                  placeholder="Cerca mazzo..."
                  value={deckSearch}
                  onChange={e => setDeckSearch(e.target.value)}
                  style={{ ...controlInputStyle, flex: '1 1 160px' }}
                />
                <select
                  aria-label="Filtra round mazzi"
                  value={deckRoundFilter}
                  onChange={e => setDeckRoundFilter(e.target.value)}
                  style={controlInputStyle}
                >
                  <option value="all">Tutti i round</option>
                  <option value="gt4">&gt; 4 round</option>
                  <option value="gte10">≥ 10 round</option>
                  <option value="lte4">≤ 4 round</option>
                </select>
                <select
                  aria-label="Ordina mazzi"
                  value={deckSort}
                  onChange={e => setDeckSort(e.target.value)}
                  style={controlInputStyle}
                >
                  <option value="games">Ordina: più giocati</option>
                  <option value="winrate">Ordina: winrate</option>
                  <option value="wins">Ordina: vittorie</option>
                </select>
                <label style={{ fontSize: 12, color: '#555', display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showUnknownDecks}
                    onChange={e => setShowUnknownDecks(e.target.checked)}
                  />
                  Mostra &quot;Unknown&quot;
                </label>
              </div>
            </StatsCard>

            <StatsCard title={`Mazzi (${visibleDecks.length})`}>
              {visibleDecks.length === 0 ? (
                <EmptyState text="Nessun mazzo corrisponde ai filtri." />
              ) : (
                visibleDecks.map(d => {
                  const isOpen = expandedDeck === d.deck
                  const barColor = getBarColor(d.winrate)
                  const matchups = fullDeckMatchups[d.deck] || []
                  const bestMatchups = matchups.filter(m => m.winrate !== null && m.winrate >= 0.5).slice(0, 4)
                  const worstMatchups = matchups
                    .filter(m => m.winrate !== null && m.winrate < 0.5)
                    .slice()
                    .sort((a, b) => a.winrate - b.winrate || b.total - a.total)
                    .slice(0, 4)

                  return (
                    <div key={d.deck} style={{ borderBottom: '0.5px solid #f0f0f0' }}>
                      <button
                        onClick={() => setExpandedDeck(isOpen ? null : d.deck)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 12,
                          padding: '10px 4px',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          textAlign: 'left',
                          color: '#1a1a1a',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 14, fontWeight: 600 }}>{d.deck}</span>
                            <span
                              style={{
                                fontSize: 10,
                                padding: '2px 6px',
                                borderRadius: 999,
                                background: '#ECEAFA',
                                color: '#3C3489',
                                fontWeight: 500,
                              }}
                            >
                              {(d.metashare * 100).toFixed(1)}% meta
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>
                            {d.entries} {d.entries === 1 ? 'lista' : 'liste'} · {d.games} round ({fmtRecord(d.wins, d.losses, d.draws)})
                            {d.topPilot ? ` · Top pilota: ${d.topPilot}` : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ textAlign: 'right', minWidth: 74 }}>
                            <div style={{ fontSize: 15, fontWeight: 600, color: barColor, fontVariantNumeric: 'tabular-nums' }}>
                              {d.games > 0 ? fmtPct(d.winrate) : '—'}
                            </div>
                            <div style={{ height: 5, borderRadius: 3, background: '#f0f0f0', marginTop: 4, width: 74 }}>
                              <div
                                style={{
                                  height: '100%',
                                  borderRadius: 3,
                                  background: barColor,
                                  width: d.games > 0 ? `${Math.round(d.winrate * 100)}%` : '0%',
                                }}
                              />
                            </div>
                          </div>
                          <span style={{ fontSize: 11, color: '#999' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div
                          style={{
                            background: '#fafafa',
                            borderRadius: 10,
                            padding: 12,
                            marginBottom: 10,
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                            gap: 14,
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 11, fontWeight: 600, color: '#666', textTransform: 'uppercase', marginBottom: 6 }}>
                              Piloti ({d.pilots.length})
                            </div>
                            {d.pilots.map(pilot => (
                              <div
                                key={pilot.name}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  fontSize: 12,
                                  padding: '4px 0',
                                  borderBottom: '0.5px solid #eee',
                                }}
                              >
                                <span style={{ fontWeight: 500 }}>
                                  {pilot.name}{' '}
                                  <span style={{ color: '#888', fontWeight: 400 }}>
                                    ({pilot.entries}x)
                                  </span>
                                </span>
                                <span style={{ fontVariantNumeric: 'tabular-nums', color: '#555' }}>
                                  {fmtRecord(pilot.wins, pilot.losses, pilot.draws)}{' '}
                                  <b style={{ color: getBarColor(pilot.winrate) }}>{fmtPct(pilot.winrate)}</b>
                                </span>
                              </div>
                            ))}
                          </div>

                          <div>
                            <div style={{ fontSize: 11, fontWeight: 600, color: '#666', textTransform: 'uppercase', marginBottom: 6 }}>
                              Migliori &amp; peggiori matchup
                            </div>
                            {matchups.length === 0 ? (
                              <div style={{ fontSize: 12, color: '#999' }}>
                                Nessun dato match-by-match nei tornei conclusi.
                              </div>
                            ) : (
                              <>
                                {bestMatchups.length > 0 && (
                                  <div style={{ marginBottom: 8 }}>
                                    <div style={{ fontSize: 10, color: '#0F6E56', fontWeight: 600, marginBottom: 2 }}>
                                      FAVOREVOLI / PARI
                                    </div>
                                    {bestMatchups.map(mu => (
                                      <div
                                        key={mu.opponent}
                                        style={{
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          fontSize: 12,
                                          padding: '3px 0',
                                        }}
                                      >
                                        <span>vs {mu.opponent}</span>
                                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                                          <b style={{ color: '#0F6E56' }}>{fmtPct(mu.winrate)}</b>{' '}
                                          <span style={{ color: '#777' }}>({fmtRecord(mu.w, mu.l, mu.d, true)})</span>
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {worstMatchups.length > 0 && (
                                  <div>
                                    <div style={{ fontSize: 10, color: '#A32D2D', fontWeight: 600, marginBottom: 2 }}>
                                      SFAVOREVOLI
                                    </div>
                                    {worstMatchups.map(mu => (
                                      <div
                                        key={mu.opponent}
                                        style={{
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          fontSize: 12,
                                          padding: '3px 0',
                                        }}
                                      >
                                        <span>vs {mu.opponent}</span>
                                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                                          <b style={{ color: '#A32D2D' }}>{fmtPct(mu.winrate)}</b>{' '}
                                          <span style={{ color: '#777' }}>({fmtRecord(mu.w, mu.l, mu.d, true)})</span>
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </StatsCard>
          </div>
        )}

        {!loading && !error && subTab === 'matrix' && (
          <div>
            <StatsCard title="Winrate Matrix (Deck vs Deck)">
              <p style={{ fontSize: 12, color: '#666', marginBottom: 12 }}>
                Leggi per riga: winrate del mazzo di riga contro il mazzo di colonna. Calcolata sui match dei tornei
                conclusi (esclusi bye e voci storiche senza dettaglio round). Clicca una cella per vedere i match.
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
                <select
                  aria-label="Numero massimo di mazzi"
                  value={matrixMaxDecks}
                  onChange={e => setMatrixMaxDecks(Number(e.target.value))}
                  style={controlInputStyle}
                >
                  <option value={8}>Top 8 mazzi</option>
                  <option value={12}>Top 12 mazzi</option>
                  <option value={16}>Top 16 mazzi</option>
                  <option value={0}>Tutti i mazzi</option>
                </select>
                <select
                  aria-label="Match minimi per mazzo"
                  value={matrixMinMatches}
                  onChange={e => setMatrixMinMatches(Number(e.target.value))}
                  style={controlInputStyle}
                >
                  <option value={1}>≥ 1 match</option>
                  <option value={3}>≥ 3 match</option>
                  <option value={5}>≥ 5 match</option>
                </select>
                <select
                  aria-label="Evidenzia mazzo"
                  value={activeHighlightDeck}
                  onChange={e => setHighlightDeck(e.target.value)}
                  style={controlInputStyle}
                >
                  <option value="">Evidenzia mazzo...</option>
                  {matrixData.decks.map(deck => (
                    <option key={deck} value={deck}>
                      {deck}
                    </option>
                  ))}
                </select>
                <label style={{ fontSize: 12, color: '#555', display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={matrixIncludeUnknown}
                    onChange={e => setMatrixIncludeUnknown(e.target.checked)}
                  />
                  Includi &quot;Unknown&quot;
                </label>
              </div>

              {/* Legend */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 14, fontSize: 11 }}>
                {[
                  { label: '< 35%', bg: '#FBE3E2', color: '#A32D2D' },
                  { label: '35–44%', bg: '#FFF0D6', color: '#8A5600' },
                  { label: '45–54%', bg: '#ECEAFA', color: '#3C3489' },
                  { label: '55–64%', bg: '#D1F0E5', color: '#085041' },
                  { label: '≥ 65%', bg: '#0F6E56', color: '#ffffff' },
                  { label: 'Mirror', bg: '#f0f0f0', color: '#666' },
                  { label: 'Nessun dato', bg: '#fafafa', color: '#999', border: '1px solid #e5e5e5' },
                ].map(item => (
                  <span
                    key={item.label}
                    style={{
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: item.bg,
                      color: item.color,
                      border: item.border || 'none',
                      fontWeight: 500,
                    }}
                  >
                    {item.label}
                  </span>
                ))}
                <span style={{ color: '#888', marginLeft: 4 }}>· Bordo tratteggiato = ≤ 2 match</span>
              </div>

              {matrixData.decks.length === 0 ? (
                <EmptyState text="Nessun match con mazzi noti disponibile nei tornei conclusi per questi filtri." />
              ) : (
                <>
                  <div style={{ fontSize: 11, color: '#777', marginBottom: 8 }}>
                    {matrixData.totalMatchesCount} match analizzati · {matrixData.decks.length} di {matrixData.allDecksCount} mazzi mostrati
                  </div>
                  <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
                    <table style={{ borderCollapse: 'separate', borderSpacing: 2, fontSize: 11, minWidth: '100%' }}>
                      <thead>
                        <tr>
                          <th
                            style={{
                              position: 'sticky',
                              left: 0,
                              zIndex: 3,
                              background: 'white',
                              padding: '6px 8px',
                              textAlign: 'left',
                              color: '#666',
                              fontWeight: 600,
                              minWidth: 110,
                            }}
                          >
                            Mazzo ↓ \ vs →
                          </th>
                          <th
                            title="Winrate totale (esclusi mirror)"
                            style={{
                              padding: '6px 6px',
                              textAlign: 'center',
                              color: '#3C3489',
                              fontWeight: 600,
                              background: '#f5f4fc',
                              borderRadius: 6,
                              minWidth: 56,
                            }}
                          >
                            Tot.
                          </th>
                          {matrixData.decks.map(colDeck => {
                            const isColHighlighted = activeHighlightDeck === colDeck
                            return (
                              <th
                                key={colDeck}
                                title={colDeck}
                                onClick={() => setHighlightDeck(isColHighlighted ? '' : colDeck)}
                                style={{
                                  padding: '6px 4px',
                                  textAlign: 'center',
                                  color: isColHighlighted ? '#3C3489' : '#444',
                                  background: isColHighlighted ? '#ECEAFA' : 'transparent',
                                  borderRadius: 6,
                                  fontWeight: 600,
                                  minWidth: 62,
                                  maxWidth: 78,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {truncateLabel(colDeck, 10)}
                              </th>
                            )
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {matrixData.decks.map(rowDeck => {
                          const isRowHighlighted = activeHighlightDeck === rowDeck
                          const tot = matrixData.totals[rowDeck]
                          const totColors = getMatrixColors(tot?.winrate ?? null)

                          return (
                            <tr key={rowDeck}>
                              <th
                                title={rowDeck}
                                onClick={() => setHighlightDeck(isRowHighlighted ? '' : rowDeck)}
                                style={{
                                  position: 'sticky',
                                  left: 0,
                                  zIndex: 2,
                                  background: isRowHighlighted ? '#ECEAFA' : 'white',
                                  color: isRowHighlighted ? '#3C3489' : '#1a1a1a',
                                  padding: '6px 8px',
                                  textAlign: 'left',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  borderRadius: 6,
                                  whiteSpace: 'nowrap',
                                  maxWidth: 140,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  boxShadow: '1px 0 0 #eee',
                                }}
                              >
                                {truncateLabel(rowDeck, 18)}
                              </th>

                              {/* Non-mirror total column */}
                              <td
                                title={`${rowDeck} — Totale non-mirror: ${tot ? fmtRecord(tot.w, tot.l, tot.d) : '0-0-0'}`}
                                style={{
                                  padding: '6px 4px',
                                  textAlign: 'center',
                                  borderRadius: 6,
                                  background: tot && tot.total > 0 ? totColors.bg : '#fafafa',
                                  color: tot && tot.total > 0 ? totColors.color : '#bbb',
                                  fontVariantNumeric: 'tabular-nums',
                                  opacity: activeHighlightDeck && !isRowHighlighted ? 0.45 : 1,
                                }}
                              >
                                {tot && tot.total > 0 ? (
                                  <>
                                    <div style={{ fontWeight: 700, fontSize: 11 }}>{fmtPct(tot.winrate)}</div>
                                    <div style={{ fontSize: 9, opacity: 0.85 }}>{tot.total}m</div>
                                  </>
                                ) : (
                                  '—'
                                )}
                              </td>

                              {matrixData.decks.map(colDeck => {
                                const cell = matrixData.cells[rowDeck][colDeck]
                                const isSelected =
                                  activeSelectedCell?.rowDeck === rowDeck &&
                                  activeSelectedCell?.colDeck === colDeck
                                const dimmed =
                                  activeHighlightDeck &&
                                  activeHighlightDeck !== rowDeck &&
                                  activeHighlightDeck !== colDeck

                                if (cell.isMirror) {
                                  return (
                                    <td
                                      key={colDeck}
                                      onClick={() => cell.total > 0 && setSelectedCell({ rowDeck, colDeck })}
                                      title={cell.total > 0 ? `Mirror ${rowDeck}: ${cell.total} match` : `Mirror ${rowDeck}`}
                                      style={{
                                        padding: '6px 4px',
                                        textAlign: 'center',
                                        borderRadius: 6,
                                        background: '#f0f0f0',
                                        color: '#777',
                                        cursor: cell.total > 0 ? 'pointer' : 'default',
                                        outline: isSelected ? '2px solid #3C3489' : 'none',
                                        opacity: dimmed ? 0.35 : 1,
                                      }}
                                    >
                                      <div style={{ fontWeight: 500, fontSize: 10 }}>Mirror</div>
                                      {cell.total > 0 && <div style={{ fontSize: 9 }}>{cell.total}m</div>}
                                    </td>
                                  )
                                }

                                if (cell.total === 0) {
                                  return (
                                    <td
                                      key={colDeck}
                                      style={{
                                        padding: '6px 4px',
                                        textAlign: 'center',
                                        borderRadius: 6,
                                        background: '#fafafa',
                                        color: '#ccc',
                                        opacity: dimmed ? 0.35 : 1,
                                      }}
                                    >
                                      —
                                    </td>
                                  )
                                }

                                const colors = getMatrixColors(cell.winrate)
                                const lowSample = cell.total <= 2

                                return (
                                  <td
                                    key={colDeck}
                                    onClick={() => setSelectedCell({ rowDeck, colDeck })}
                                    title={`${rowDeck} vs ${colDeck}: ${fmtPct(cell.winrate)} (${fmtRecord(cell.w, cell.l, cell.d)})`}
                                    style={{
                                      padding: '6px 4px',
                                      textAlign: 'center',
                                      borderRadius: 6,
                                      background: colors.bg,
                                      color: colors.color,
                                      cursor: 'pointer',
                                      fontVariantNumeric: 'tabular-nums',
                                      border: lowSample ? '1px dashed rgba(0,0,0,0.28)' : '1px solid transparent',
                                      outline: isSelected ? '2px solid #3C3489' : 'none',
                                      opacity: dimmed ? 0.3 : 1,
                                    }}
                                  >
                                    <div style={{ fontWeight: 700, fontSize: 11 }}>{fmtPct(cell.winrate)}</div>
                                    <div style={{ fontSize: 9, opacity: 0.9 }}>
                                      {fmtRecord(cell.w, cell.l, cell.d, true)}
                                    </div>
                                  </td>
                                )
                              })}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </StatsCard>

            {/* Interactive Cell Detail Panel */}
            {activeSelectedCell && (
              <StatsCard
                title={`Dettaglio matchup: ${activeSelectedCell.rowDeck} vs ${activeSelectedCell.colDeck}`}
                extra={
                  <button
                    onClick={() => setSelectedCell(null)}
                    aria-label="Chiudi dettaglio matchup"
                    style={{
                      border: '0.5px solid #ccc',
                      background: 'white',
                      borderRadius: 6,
                      padding: '2px 8px',
                      fontSize: 12,
                      cursor: 'pointer',
                      color: '#555',
                    }}
                  >
                    ✕
                  </button>
                }
              >
                {activeSelectedCell.cell.isMirror ? (
                  <div style={{ fontSize: 13, color: '#555', marginBottom: 10 }}>
                    Mirror match di <b>{activeSelectedCell.rowDeck}</b> · {activeSelectedCell.cell.total} match disputati.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    <SummaryPill
                      label="Match WR"
                      value={fmtPct(activeSelectedCell.cell.winrate)}
                      color={getBarColor(activeSelectedCell.cell.winrate)}
                    />
                    <SummaryPill
                      label="Record (W-L-D)"
                      value={fmtRecord(activeSelectedCell.cell.w, activeSelectedCell.cell.l, activeSelectedCell.cell.d)}
                    />
                    <SummaryPill
                      label="Game WR"
                      value={
                        activeSelectedCell.cell.gw + activeSelectedCell.cell.gl > 0
                          ? `${fmtPct(activeSelectedCell.cell.gw / (activeSelectedCell.cell.gw + activeSelectedCell.cell.gl))} (${activeSelectedCell.cell.gw}-${activeSelectedCell.cell.gl})`
                          : '—'
                      }
                    />
                    <SummaryPill label="Match totali" value={String(activeSelectedCell.cell.total)} />
                  </div>
                )}

                <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                  {activeSelectedCell.cell.matches
                    .slice()
                    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.round || 0) - (a.round || 0))
                    .map(m => {
                      const rowIsP1 = m.perspective === 'p1'
                      const outcome =
                        m.perspective === 'mirror'
                          ? null
                          : rowIsP1
                            ? m.s1 > m.s2
                              ? 'W'
                              : m.s1 < m.s2
                                ? 'L'
                                : 'D'
                            : m.s2 > m.s1
                              ? 'W'
                              : m.s2 < m.s1
                                ? 'L'
                                : 'D'
                      const outcomeStyle =
                        outcome === 'W'
                          ? { bg: '#D1F0E5', color: '#085041' }
                          : outcome === 'L'
                            ? { bg: '#FBE3E2', color: '#A32D2D' }
                            : { bg: '#FFF0D6', color: '#8A5600' }

                      return (
                        <div
                          key={`${m.id}-${m.perspective}`}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 8,
                            padding: '8px 0',
                            borderBottom: '0.5px solid #f0f0f0',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ color: '#666', minWidth: 140 }}>
                            <div style={{ fontWeight: 500, color: '#333' }}>{m.tournamentName}</div>
                            <div>
                              {m.date} · Round {m.round}
                            </div>
                          </div>
                          <div style={{ flex: 1, minWidth: 180, fontVariantNumeric: 'tabular-nums' }}>
                            <span style={{ fontWeight: m.s1 > m.s2 ? 700 : 400 }}>
                              {m.p1} <span style={{ color: '#777' }}>({m.deck1})</span>
                            </span>{' '}
                            <b>
                              {m.s1} - {m.s2}
                            </b>{' '}
                            <span style={{ fontWeight: m.s2 > m.s1 ? 700 : 400 }}>
                              {m.p2} <span style={{ color: '#777' }}>({m.deck2})</span>
                            </span>
                          </div>
                          {outcome && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: 6,
                                background: outcomeStyle.bg,
                                color: outcomeStyle.color,
                              }}
                            >
                              {outcome}
                            </span>
                          )}
                        </div>
                      )
                    })}
                </div>
              </StatsCard>
            )}
          </div>
        )}

        {!loading && !error && subTab === 'players' && (
          <div>
            <StatsCard title="Filtri giocatori">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <input
                  placeholder="Cerca giocatore o mazzo..."
                  value={playerSearch}
                  onChange={e => setPlayerSearch(e.target.value)}
                  style={{ ...controlInputStyle, flex: '1 1 180px' }}
                />
                <select
                  aria-label="Filtra round giocatori"
                  value={playerRoundFilter}
                  onChange={e => setPlayerRoundFilter(e.target.value)}
                  style={controlInputStyle}
                >
                  <option value="all">Tutti i round</option>
                  <option value="gt4">&gt; 4 round</option>
                  <option value="gte10">≥ 10 round</option>
                </select>
                <select
                  aria-label="Ordina giocatori"
                  value={playerSort}
                  onChange={e => setPlayerSort(e.target.value)}
                  style={controlInputStyle}
                >
                  <option value="games">Ordina: round giocati</option>
                  <option value="winrate">Ordina: winrate %</option>
                  <option value="pts">Ordina: punti totali</option>
                  <option value="avgPts">Ordina: media pt/torneo</option>
                  <option value="tournaments">Ordina: tornei</option>
                </select>
              </div>
            </StatsCard>

            <StatsCard title={`Giocatori (${visiblePlayers.length})`}>
              {visiblePlayers.length === 0 ? (
                <EmptyState text="Nessun giocatore corrisponde ai filtri." />
              ) : (
                visiblePlayers.map(p => {
                  const isOpen = expandedPlayer === p.name
                  const barColor = getBarColor(p.winrate)

                  return (
                    <div key={p.name} style={{ borderBottom: '0.5px solid #f0f0f0' }}>
                      <button
                        onClick={() => setExpandedPlayer(isOpen ? null : p.name)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 12,
                          padding: '10px 4px',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          textAlign: 'left',
                          color: '#1a1a1a',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</span>
                            <span
                              style={{
                                fontSize: 10,
                                padding: '2px 6px',
                                borderRadius: 999,
                                background: '#f0f0f0',
                                color: '#555',
                              }}
                            >
                              {p.mainDeck}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>
                            {p.games} round ({fmtRecord(p.wins, p.losses, p.draws)}) · {p.tournaments} tornei · {p.pts}pt (media{' '}
                            {p.avgPts.toFixed(1)} pt)
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ textAlign: 'right', minWidth: 74 }}>
                            <div style={{ fontSize: 15, fontWeight: 600, color: barColor, fontVariantNumeric: 'tabular-nums' }}>
                              {p.games > 0 ? fmtPct(p.winrate) : '—'}
                            </div>
                            <div style={{ height: 5, borderRadius: 3, background: '#f0f0f0', marginTop: 4, width: 74 }}>
                              <div
                                style={{
                                  height: '100%',
                                  borderRadius: 3,
                                  background: barColor,
                                  width: p.games > 0 ? `${Math.round(p.winrate * 100)}%` : '0%',
                                }}
                              />
                            </div>
                          </div>
                          <span style={{ fontSize: 11, color: '#999' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div
                          style={{
                            background: '#fafafa',
                            borderRadius: 10,
                            padding: 12,
                            marginBottom: 10,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 14,
                          }}
                        >
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                              gap: 14,
                            }}
                          >
                            {/* Mazzi giocati */}
                            <div>
                              <div style={{ fontSize: 11, fontWeight: 600, color: '#666', textTransform: 'uppercase', marginBottom: 6 }}>
                                Mazzi giocati ({p.decks.length})
                              </div>
                              {p.decks.map(d => (
                                <div
                                  key={d.deck}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    fontSize: 12,
                                    padding: '4px 0',
                                    borderBottom: '0.5px solid #eee',
                                  }}
                                >
                                  <span style={{ fontWeight: 500 }}>
                                    {d.deck} <span style={{ color: '#888', fontWeight: 400 }}>({d.tournaments}x)</span>
                                  </span>
                                  <span style={{ fontVariantNumeric: 'tabular-nums', color: '#555' }}>
                                    {fmtRecord(d.wins, d.losses, d.draws)}{' '}
                                    <b style={{ color: getBarColor(d.winrate) }}>{fmtPct(d.winrate)}</b>
                                  </span>
                                </div>
                              ))}
                            </div>

                            {/* Head-to-head */}
                            <div>
                              <div style={{ fontSize: 11, fontWeight: 600, color: '#666', textTransform: 'uppercase', marginBottom: 6 }}>
                                Scontri diretti (Head-to-Head)
                              </div>
                              {p.h2h.length === 0 ? (
                                <div style={{ fontSize: 12, color: '#999' }}>
                                  Nessun match dettagliato nei tornei conclusi.
                                </div>
                              ) : (
                                <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                                  {p.h2h.map(opp => (
                                    <div
                                      key={opp.opponent}
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        fontSize: 12,
                                        padding: '4px 0',
                                        borderBottom: '0.5px solid #eee',
                                      }}
                                    >
                                      <span style={{ fontWeight: 500 }}>vs {opp.opponent}</span>
                                      <span style={{ fontVariantNumeric: 'tabular-nums', color: '#555' }}>
                                        {fmtRecord(opp.w, opp.l, opp.d)}{' '}
                                        <b style={{ color: getBarColor(opp.winrate) }}>{fmtPct(opp.winrate)}</b>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Storico tornei */}
                          <div>
                            <div style={{ fontSize: 11, fontWeight: 600, color: '#666', textTransform: 'uppercase', marginBottom: 6 }}>
                              Storico tornei ({p.history.length})
                            </div>
                            <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                              {p.history.map((h, idx) => (
                                <div
                                  key={`${h.tournamentId || 'legacy'}-${h.date}-${idx}`}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: 6,
                                    fontSize: 12,
                                    padding: '4px 0',
                                    borderBottom: '0.5px solid #eee',
                                  }}
                                >
                                  <span>
                                    <b>{h.tournamentName}</b>{' '}
                                    <span style={{ color: '#888' }}>({h.date})</span>
                                  </span>
                                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontVariantNumeric: 'tabular-nums' }}>
                                    <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 6, background: '#eee', color: '#444' }}>
                                      {h.deck}
                                    </span>
                                    <span>{fmtRecord(h.wins, h.losses, h.draws)}</span>
                                    <b style={{ color: '#534AB7' }}>{h.pts}pt</b>
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </StatsCard>
          </div>
        )}
      </main>
    </div>
  )
}

function StatsCard({ title, extra, children }) {
  return (
    <div style={{ background: 'white', borderRadius: 12, border: '0.5px solid #e0e0e0', padding: 16, marginBottom: 12 }}>
      {(title || extra) && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          {title && (
            <div style={{ fontSize: 11, fontWeight: 600, color: '#666', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {title}
            </div>
          )}
          {extra}
        </div>
      )}
      {children}
    </div>
  )
}

function StatsRow({ children }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 0',
        borderBottom: '0.5px solid #f2f2f2',
      }}
    >
      {children}
    </div>
  )
}

function SummaryPill({ label, value, color = '#1a1a1a' }) {
  return (
    <div
      style={{
        background: '#f5f5f5',
        borderRadius: 8,
        padding: '6px 10px',
        fontSize: 12,
      }}
    >
      <span style={{ color: '#666', marginRight: 6 }}>{label}:</span>
      <b style={{ color, fontVariantNumeric: 'tabular-nums' }}>{value}</b>
    </div>
  )
}

function EmptyState({ text = 'Nessun dato ancora.' }) {
  return <div style={{ textAlign: 'center', padding: '24px 0', color: '#999', fontSize: 13 }}>{text}</div>
}
