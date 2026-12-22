import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabase'
import { useTheme } from '../hooks/useTheme'
import { getChartThemeOptions } from '../utils'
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
import { Card, Row, Empty, ThemeToggle, PageLoader } from './ui'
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

const fmtPct = value =>
  value === null || value === undefined || Number.isNaN(value) ? '—' : `${Math.round(value * 100)}%`
const fmtRecord = (w, l, d, compact = false) => (compact && !d ? `${w}-${l}` : `${w}-${l}-${d}`)

function getBarColor(wr) {
  if (wr >= 0.55) return 'var(--success-solid)'
  if (wr >= 0.45) return 'var(--primary-accent)'
  if (wr >= 0.35) return 'var(--warning)'
  return 'var(--danger-accent)'
}

function getMatrixClass(wr) {
  if (wr === null || wr === undefined) return 'mx-empty'
  if (wr >= 0.65) return 'mx-high'
  if (wr >= 0.55) return 'mx-good'
  if (wr >= 0.45) return 'mx-mid'
  if (wr >= 0.35) return 'mx-low'
  return 'mx-bad'
}

function truncateLabel(text, max = 14) {
  if (!text) return ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export default function PublicStatsView() {
  const { isDark } = useTheme()
  const chartColors = getChartThemeOptions(isDark)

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
  const knownDecks = useMemo(() => deckStats.filter(d => d.deck !== 'Unknown'), [deckStats])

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
  const totalDeckEntries = deckStats.reduce((sum, d) => sum + d.entries, 0)

  const navTabs = [
    { id: 'overview', label: 'Panoramica', icon: '🏆' },
    { id: 'decks', label: 'Mazzi', icon: '🃏' },
    { id: 'matrix', label: 'Matrix', icon: '🔥' },
    { id: 'players', label: 'Giocatori', icon: '👤' },
  ]

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <div className="topbar-title">📊 MTG Pauper — Statistiche</div>
            <div className="topbar-subtitle">
              Modalità sola lettura · Solo tornei conclusi per i mazzi
            </div>
          </div>
          <div className="topbar-actions">
            <select
              className="topbar-select"
              aria-label="Filtra per stagione"
              value={selectedSeasonId}
              onChange={e => {
                setSelectedSeasonId(e.target.value)
                setWeekFilter('all')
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
            <a href="#/play" className="topbar-link">
              ⚔️ Torneo live
            </a>
            <ThemeToggle onDark />
          </div>
        </div>
      </header>

      <main className="app-shell app-shell--wide">
        {selectedSeason && (
          <div className="season-ribbon">
            <span>
              <b>{selectedSeason.name}</b> · {selectedSeason.start_date} → {selectedSeason.end_date}
              {selectedSeason.active && (
                <span className="badge badge--success" style={{ marginLeft: 8 }}>
                  in corso
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedSeasonId('')
                setWeekFilter('all')
              }}
              style={{
                border: 'none',
                background: 'none',
                color: 'var(--primary-text)',
                fontSize: 12,
                cursor: 'pointer',
                textDecoration: 'underline',
                padding: 0,
              }}
            >
              Mostra tutto
            </button>
          </div>
        )}

        <nav className="nav-tabs" aria-label="Sezioni statistiche">
          {navTabs.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`nav-tab ${subTab === t.id ? 'is-active' : ''}`}
            >
              <span className="nav-tab-icon">{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        {loading && (
          <Card>
            <PageLoader text="Caricamento statistiche..." />
          </Card>
        )}

        {!loading && error && <div className="error-banner">{error}</div>}

        {!loading && !error && subTab === 'overview' && (
          <div>
            <div className="kpi-grid">
              {[
                { label: 'Tornei conclusi', value: filteredTournaments.length },
                { label: 'Match registrati', value: matchRecords.length },
                { label: 'Giocatori', value: playerStats.length },
                { label: 'Mazzi unici', value: knownDecks.length },
              ].map(kpi => (
                <div key={kpi.label} className="kpi-card">
                  <div className="kpi-value">{kpi.value}</div>
                  <div className="kpi-label">{kpi.label}</div>
                </div>
              ))}
            </div>

            <Card
              title="Classifica"
              extra={
                <select
                  className="select select--sm"
                  aria-label="Filtra settimana"
                  value={effectiveWeekFilter}
                  onChange={e => setWeekFilter(e.target.value)}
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
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginBottom: 8 }}>
                    Se vengono giocati più tornei nella stessa settimana, conta solo il miglior punteggio settimanale per giocatore.
                  </div>
                  {standings.length === 0 ? (
                    <Empty />
                  ) : (
                    standings.map((p, i) => (
                      <Row key={p.name}>
                        <span style={{ minWidth: 26, textAlign: 'center', color: i < 3 ? 'var(--warning)' : 'var(--text-muted)', fontSize: 13 }}>
                          {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}
                        </span>
                        <span style={{ flex: 1, fontWeight: 500, fontSize: 14 }}>{p.name}</span>
                        <span className="tabular" style={{ fontSize: 11, color: 'var(--text-subtle)', whiteSpace: 'nowrap' }}>
                          {p.avgPts.toFixed(1)} pt/torneo
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {p.count} sett.
                        </span>
                        <span className="tabular" style={{ minWidth: 46, textAlign: 'right', color: 'var(--primary-accent)', fontWeight: 600, fontSize: 14 }}>
                          {p.total}pt
                        </span>
                      </Row>
                    ))
                  )}
                </>
              ) : weekData.length === 0 ? (
                <Empty />
              ) : (
                weekData.map((p, i) => (
                  <Row key={p.id || `${p.player_name}-${p.week_start}`}>
                    <span style={{ minWidth: 26, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                      {i + 1}
                    </span>
                    <span style={{ flex: 1, fontWeight: 500, fontSize: 14 }}>{p.player_name}</span>
                    <span className="badge badge--neutral">{p.deck || 'Unknown'}</span>
                    <span className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {fmtRecord(Number(p.wins) || 0, Number(p.losses) || 0, Number(p.draws) || 0)}
                    </span>
                    <span className="tabular" style={{ minWidth: 42, textAlign: 'right', color: 'var(--primary-accent)', fontWeight: 600 }}>
                      {p.pts}pt
                    </span>
                  </Row>
                ))
              )}
            </Card>

            {(top5Players.length > 0 || top8Decks.length > 0) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
                {top5Players.length > 0 && (
                  <Card title="Top 5 — Punti">
                    <div style={{ height: 220 }}>
                      <Bar
                        data={{
                          labels: top5Players.map(p => p.name),
                          datasets: [
                            {
                              label: 'Punti',
                              data: top5Players.map(p => p.total),
                              backgroundColor: isDark ? '#8f84f2' : '#534ab7',
                              borderRadius: 6,
                            },
                          ],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          plugins: {
                            legend: { display: false },
                            tooltip: {
                              backgroundColor: chartColors.tooltipBg,
                              titleColor: chartColors.tooltipFg,
                              bodyColor: chartColors.tooltipFg,
                            },
                          },
                          scales: {
                            x: {
                              ticks: { color: chartColors.tickColor },
                              grid: { display: false },
                            },
                            y: {
                              beginAtZero: true,
                              ticks: { color: chartColors.tickColor },
                              grid: { color: chartColors.gridColor },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>
                )}

                {top8Decks.length > 0 && (
                  <Card title="Metagame — Top 8 Mazzi">
                    <div style={{ height: Math.max(220, top8Decks.length * 28) }}>
                      <Bar
                        data={{
                          labels: top8Decks.map(d => truncateLabel(d.deck, 18)),
                          datasets: [
                            {
                              label: 'Metashare %',
                              data: top8Decks.map(d =>
                                totalDeckEntries > 0
                                  ? Number(((d.entries / totalDeckEntries) * 100).toFixed(1))
                                  : 0
                              ),
                              backgroundColor: isDark ? '#1fa882' : '#0f6e56',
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
                              backgroundColor: chartColors.tooltipBg,
                              titleColor: chartColors.tooltipFg,
                              bodyColor: chartColors.tooltipFg,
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
                              ticks: { color: chartColors.tickColor, callback: v => `${v}%` },
                              grid: { color: chartColors.gridColor },
                            },
                            y: {
                              ticks: { color: chartColors.tickColor },
                              grid: { display: false },
                            },
                          },
                        }}
                      />
                    </div>
                  </Card>
                )}
              </div>
            )}

            <Card title={`Storico tornei conclusi (${tournamentSummaries.length})`}>
              {tournamentSummaries.length === 0 ? (
                <Empty text="Nessun torneo concluso in questo periodo." />
              ) : (
                tournamentSummaries.map(t => {
                  const isOpen = expandedTournamentId === t.id
                  return (
                    <div key={t.id} className="accordion-item">
                      <button
                        type="button"
                        className="accordion-btn"
                        onClick={() => setExpandedTournamentId(isOpen ? null : t.id)}
                        style={{ flexWrap: 'wrap' }}
                      >
                        <div style={{ flex: 1, minWidth: 160 }}>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{t.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {t.date} · {t.rounds} round · {t.playersCount} giocatori
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {t.winner && (
                            <span className="badge badge--warning">
                              🥇 {t.winner.player_name} ({t.winner.deck || 'Unknown'})
                            </span>
                          )}
                          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="detail-panel" style={{ overflowX: 'auto' }}>
                          {t.standings.length === 0 ? (
                            <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
                              Classifica non disponibile per questo torneo.
                            </div>
                          ) : (
                            <table className="stats-table">
                              <thead>
                                <tr>
                                  <th style={{ textAlign: 'left' }}>#</th>
                                  <th style={{ textAlign: 'left' }}>Giocatore</th>
                                  <th style={{ textAlign: 'left' }}>Mazzo</th>
                                  <th style={{ textAlign: 'center' }}>W-L-D</th>
                                  <th style={{ textAlign: 'right' }}>Punti</th>
                                </tr>
                              </thead>
                              <tbody>
                                {t.standings.map((row, idx) => (
                                  <tr key={row.id || `${row.player_name}-${idx}`}>
                                    <td style={{ color: idx < 3 ? 'var(--warning)' : 'var(--text-muted)' }}>{idx + 1}</td>
                                    <td style={{ fontWeight: 500 }}>{row.player_name}</td>
                                    <td style={{ color: 'var(--text-muted)' }}>{row.deck || 'Unknown'}</td>
                                    <td className="tabular" style={{ textAlign: 'center' }}>
                                      {fmtRecord(Number(row.wins) || 0, Number(row.losses) || 0, Number(row.draws) || 0)}
                                    </td>
                                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 600, color: 'var(--primary-accent)' }}>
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
            </Card>
          </div>
        )}

        {!loading && !error && subTab === 'decks' && (
          <div>
            <Card title="Filtri mazzi">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <input
                  className="input input--sm"
                  placeholder="Cerca mazzo..."
                  value={deckSearch}
                  onChange={e => setDeckSearch(e.target.value)}
                  style={{ flex: '1 1 160px' }}
                />
                <select
                  className="select select--sm"
                  aria-label="Filtra round mazzi"
                  value={deckRoundFilter}
                  onChange={e => setDeckRoundFilter(e.target.value)}
                >
                  <option value="all">Tutti i round</option>
                  <option value="gt4">&gt; 4 round</option>
                  <option value="gte10">≥ 10 round</option>
                  <option value="lte4">≤ 4 round</option>
                </select>
                <select
                  className="select select--sm"
                  aria-label="Ordina mazzi"
                  value={deckSort}
                  onChange={e => setDeckSort(e.target.value)}
                >
                  <option value="games">Ordina: più giocati</option>
                  <option value="winrate">Ordina: winrate</option>
                  <option value="wins">Ordina: vittorie</option>
                </select>
                <label style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showUnknownDecks}
                    onChange={e => setShowUnknownDecks(e.target.checked)}
                  />
                  Mostra &quot;Unknown&quot;
                </label>
              </div>
            </Card>

            <Card title={`Mazzi (${visibleDecks.length})`}>
              {visibleDecks.length === 0 ? (
                <Empty text="Nessun mazzo corrisponde ai filtri." />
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
                    <div key={d.deck} className="accordion-item">
                      <button
                        type="button"
                        className="accordion-btn"
                        onClick={() => setExpandedDeck(isOpen ? null : d.deck)}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 14, fontWeight: 600 }}>{d.deck}</span>
                            <span className="badge badge--primary">{(d.metashare * 100).toFixed(1)}% meta</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {d.entries} {d.entries === 1 ? 'lista' : 'liste'} · {d.games} round ({fmtRecord(d.wins, d.losses, d.draws)})
                            {d.topPilot ? ` · Top pilota: ${d.topPilot}` : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ textAlign: 'right', minWidth: 74 }}>
                            <div className="tabular" style={{ fontSize: 15, fontWeight: 600, color: barColor }}>
                              {d.games > 0 ? fmtPct(d.winrate) : '—'}
                            </div>
                            <div className="progress-track" style={{ marginTop: 4, width: 74 }}>
                              <div
                                className="progress-fill"
                                style={{
                                  background: barColor,
                                  width: d.games > 0 ? `${Math.round(d.winrate * 100)}%` : '0%',
                                }}
                              />
                            </div>
                          </div>
                          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div
                          className="detail-panel"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                            gap: 14,
                          }}
                        >
                          <div>
                            <div className="card-title" style={{ marginBottom: 6 }}>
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
                                  padding: '5px 0',
                                  borderBottom: '1px solid var(--border)',
                                }}
                              >
                                <span style={{ fontWeight: 500 }}>
                                  {pilot.name}{' '}
                                  <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>
                                    ({pilot.entries}x)
                                  </span>
                                </span>
                                <span className="tabular" style={{ color: 'var(--text-muted)' }}>
                                  {fmtRecord(pilot.wins, pilot.losses, pilot.draws)}{' '}
                                  <b style={{ color: getBarColor(pilot.winrate) }}>{fmtPct(pilot.winrate)}</b>
                                </span>
                              </div>
                            ))}
                          </div>

                          <div>
                            <div className="card-title" style={{ marginBottom: 6 }}>
                              Migliori &amp; peggiori matchup
                            </div>
                            {matchups.length === 0 ? (
                              <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
                                Nessun dato match-by-match nei tornei conclusi.
                              </div>
                            ) : (
                              <>
                                {bestMatchups.length > 0 && (
                                  <div style={{ marginBottom: 8 }}>
                                    <div style={{ fontSize: 10, color: 'var(--success-text)', fontWeight: 600, marginBottom: 2 }}>
                                      FAVOREVOLI / PARI
                                    </div>
                                    {bestMatchups.map(mu => (
                                      <div
                                        key={mu.opponent}
                                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}
                                      >
                                        <span>vs {mu.opponent}</span>
                                        <span className="tabular">
                                          <b style={{ color: 'var(--success-text)' }}>{fmtPct(mu.winrate)}</b>{' '}
                                          <span style={{ color: 'var(--text-muted)' }}>({fmtRecord(mu.w, mu.l, mu.d, true)})</span>
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {worstMatchups.length > 0 && (
                                  <div>
                                    <div style={{ fontSize: 10, color: 'var(--danger-text)', fontWeight: 600, marginBottom: 2 }}>
                                      SFAVOREVOLI
                                    </div>
                                    {worstMatchups.map(mu => (
                                      <div
                                        key={mu.opponent}
                                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}
                                      >
                                        <span>vs {mu.opponent}</span>
                                        <span className="tabular">
                                          <b style={{ color: 'var(--danger-text)' }}>{fmtPct(mu.winrate)}</b>{' '}
                                          <span style={{ color: 'var(--text-muted)' }}>({fmtRecord(mu.w, mu.l, mu.d, true)})</span>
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
            </Card>
          </div>
        )}

        {!loading && !error && subTab === 'matrix' && (
          <div>
            <Card title="Winrate Matrix (Deck vs Deck)">
              <p className="card-desc">
                Leggi per riga: winrate del mazzo di riga contro il mazzo di colonna. Calcolata sui match dei tornei
                conclusi (esclusi bye e voci storiche senza dettaglio round). Clicca una cella per vedere i match.
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
                <select
                  className="select select--sm"
                  aria-label="Numero massimo di mazzi"
                  value={matrixMaxDecks}
                  onChange={e => setMatrixMaxDecks(Number(e.target.value))}
                >
                  <option value={8}>Top 8 mazzi</option>
                  <option value={12}>Top 12 mazzi</option>
                  <option value={16}>Top 16 mazzi</option>
                  <option value={0}>Tutti i mazzi</option>
                </select>
                <select
                  className="select select--sm"
                  aria-label="Match minimi per mazzo"
                  value={matrixMinMatches}
                  onChange={e => setMatrixMinMatches(Number(e.target.value))}
                >
                  <option value={1}>≥ 1 match</option>
                  <option value={3}>≥ 3 match</option>
                  <option value={5}>≥ 5 match</option>
                </select>
                <select
                  className="select select--sm"
                  aria-label="Evidenzia mazzo"
                  value={activeHighlightDeck}
                  onChange={e => setHighlightDeck(e.target.value)}
                >
                  <option value="">Evidenzia mazzo...</option>
                  {matrixData.decks.map(deck => (
                    <option key={deck} value={deck}>
                      {deck}
                    </option>
                  ))}
                </select>
                <label style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={matrixIncludeUnknown}
                    onChange={e => setMatrixIncludeUnknown(e.target.checked)}
                  />
                  Includi &quot;Unknown&quot;
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 14, fontSize: 11 }}>
                {[
                  { label: '< 35%', cls: 'mx-bad' },
                  { label: '35–44%', cls: 'mx-low' },
                  { label: '45–54%', cls: 'mx-mid' },
                  { label: '55–64%', cls: 'mx-good' },
                  { label: '≥ 65%', cls: 'mx-high' },
                  { label: 'Mirror', cls: 'mx-mirror' },
                  { label: 'Nessun dato', cls: 'mx-empty' },
                ].map(item => (
                  <span
                    key={item.label}
                    className={item.cls}
                    style={{
                      padding: '2px 8px',
                      borderRadius: 6,
                      fontWeight: 500,
                      border: item.cls === 'mx-empty' ? '1px solid var(--border)' : 'none',
                    }}
                  >
                    {item.label}
                  </span>
                ))}
                <span style={{ color: 'var(--text-subtle)', marginLeft: 4 }}>· Bordo tratteggiato = ≤ 2 match</span>
              </div>

              {matrixData.decks.length === 0 ? (
                <Empty text="Nessun match con mazzi noti disponibile nei tornei conclusi per questi filtri." />
              ) : (
                <>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
                    {matrixData.totalMatchesCount} match analizzati · {matrixData.decks.length} di {matrixData.allDecksCount} mazzi mostrati
                  </div>
                  <div className="matrix-wrap">
                    <table className="matrix-table">
                      <thead>
                        <tr>
                          <th className="matrix-sticky-head">Mazzo ↓ \ vs →</th>
                          <th
                            title="Winrate totale (esclusi mirror)"
                            style={{
                              padding: '6px 6px',
                              textAlign: 'center',
                              color: 'var(--primary-text)',
                              fontWeight: 600,
                              background: 'var(--primary-soft)',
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
                                  color: isColHighlighted ? 'var(--primary-text)' : 'var(--text-muted)',
                                  background: isColHighlighted ? 'var(--primary-soft)' : 'transparent',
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
                          const totCls = getMatrixClass(tot?.winrate ?? null)

                          return (
                            <tr key={rowDeck}>
                              <th
                                title={rowDeck}
                                onClick={() => setHighlightDeck(isRowHighlighted ? '' : rowDeck)}
                                className={`matrix-sticky-col ${isRowHighlighted ? 'is-highlighted' : ''}`}
                              >
                                {truncateLabel(rowDeck, 18)}
                              </th>

                              <td
                                title={`${rowDeck} — Totale non-mirror: ${tot ? fmtRecord(tot.w, tot.l, tot.d) : '0-0-0'}`}
                                className={`matrix-cell ${tot && tot.total > 0 ? totCls : 'mx-empty'} ${
                                  activeHighlightDeck && !isRowHighlighted ? 'matrix-cell--dimmed' : ''
                                }`}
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
                                      className={`matrix-cell mx-mirror ${cell.total > 0 ? 'matrix-cell--clickable' : ''} ${
                                        isSelected ? 'matrix-cell--selected' : ''
                                      } ${dimmed ? 'matrix-cell--dimmed' : ''}`}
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
                                      className={`matrix-cell mx-empty ${dimmed ? 'matrix-cell--dimmed' : ''}`}
                                    >
                                      —
                                    </td>
                                  )
                                }

                                const cellCls = getMatrixClass(cell.winrate)
                                const lowSample = cell.total <= 2

                                return (
                                  <td
                                    key={colDeck}
                                    onClick={() => setSelectedCell({ rowDeck, colDeck })}
                                    title={`${rowDeck} vs ${colDeck}: ${fmtPct(cell.winrate)} (${fmtRecord(cell.w, cell.l, cell.d)})`}
                                    className={`matrix-cell matrix-cell--clickable ${cellCls} ${
                                      lowSample ? 'matrix-cell--low' : ''
                                    } ${isSelected ? 'matrix-cell--selected' : ''} ${
                                      dimmed ? 'matrix-cell--dimmed' : ''
                                    }`}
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
            </Card>

            {activeSelectedCell && (
              <Card
                title={`Dettaglio matchup: ${activeSelectedCell.rowDeck} vs ${activeSelectedCell.colDeck}`}
                extra={
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setSelectedCell(null)}
                    aria-label="Chiudi dettaglio matchup"
                  >
                    ✕
                  </button>
                }
              >
                {activeSelectedCell.cell.isMirror ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}>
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
                      const badgeCls =
                        outcome === 'W'
                          ? 'badge badge--success'
                          : outcome === 'L'
                            ? 'badge badge--danger'
                            : 'badge badge--warning'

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
                            borderBottom: '1px solid var(--border)',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ color: 'var(--text-muted)', minWidth: 140 }}>
                            <div style={{ fontWeight: 500, color: 'var(--text)' }}>{m.tournamentName}</div>
                            <div>
                              {m.date} · Round {m.round}
                            </div>
                          </div>
                          <div className="tabular" style={{ flex: 1, minWidth: 180 }}>
                            <span style={{ fontWeight: m.s1 > m.s2 ? 700 : 400 }}>
                              {m.p1} <span style={{ color: 'var(--text-subtle)' }}>({m.deck1})</span>
                            </span>{' '}
                            <b>
                              {m.s1} - {m.s2}
                            </b>{' '}
                            <span style={{ fontWeight: m.s2 > m.s1 ? 700 : 400 }}>
                              {m.p2} <span style={{ color: 'var(--text-subtle)' }}>({m.deck2})</span>
                            </span>
                          </div>
                          {outcome && <span className={badgeCls}>{outcome}</span>}
                        </div>
                      )
                    })}
                </div>
              </Card>
            )}
          </div>
        )}

        {!loading && !error && subTab === 'players' && (
          <div>
            <Card title="Filtri giocatori">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <input
                  className="input input--sm"
                  placeholder="Cerca giocatore o mazzo..."
                  value={playerSearch}
                  onChange={e => setPlayerSearch(e.target.value)}
                  style={{ flex: '1 1 180px' }}
                />
                <select
                  className="select select--sm"
                  aria-label="Filtra round giocatori"
                  value={playerRoundFilter}
                  onChange={e => setPlayerRoundFilter(e.target.value)}
                >
                  <option value="all">Tutti i round</option>
                  <option value="gt4">&gt; 4 round</option>
                  <option value="gte10">≥ 10 round</option>
                </select>
                <select
                  className="select select--sm"
                  aria-label="Ordina giocatori"
                  value={playerSort}
                  onChange={e => setPlayerSort(e.target.value)}
                >
                  <option value="games">Ordina: round giocati</option>
                  <option value="winrate">Ordina: winrate %</option>
                  <option value="pts">Ordina: punti totali</option>
                  <option value="avgPts">Ordina: media pt/torneo</option>
                  <option value="tournaments">Ordina: tornei</option>
                </select>
              </div>
            </Card>

            <Card title={`Giocatori (${visiblePlayers.length})`}>
              {visiblePlayers.length === 0 ? (
                <Empty text="Nessun giocatore corrisponde ai filtri." />
              ) : (
                visiblePlayers.map(p => {
                  const isOpen = expandedPlayer === p.name
                  const barColor = getBarColor(p.winrate)

                  return (
                    <div key={p.name} className="accordion-item">
                      <button
                        type="button"
                        className="accordion-btn"
                        onClick={() => setExpandedPlayer(isOpen ? null : p.name)}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</span>
                            <span className="badge badge--neutral">{p.mainDeck}</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {p.games} round ({fmtRecord(p.wins, p.losses, p.draws)}) · {p.tournaments} tornei · {p.pts}pt (media{' '}
                            {p.avgPts.toFixed(1)} pt)
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ textAlign: 'right', minWidth: 74 }}>
                            <div className="tabular" style={{ fontSize: 15, fontWeight: 600, color: barColor }}>
                              {p.games > 0 ? fmtPct(p.winrate) : '—'}
                            </div>
                            <div className="progress-track" style={{ marginTop: 4, width: 74 }}>
                              <div
                                className="progress-fill"
                                style={{
                                  background: barColor,
                                  width: p.games > 0 ? `${Math.round(p.winrate * 100)}%` : '0%',
                                }}
                              />
                            </div>
                          </div>
                          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div
                          className="detail-panel"
                          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
                        >
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                            <div>
                              <div className="card-title" style={{ marginBottom: 6 }}>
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
                                    borderBottom: '1px solid var(--border)',
                                  }}
                                >
                                  <span style={{ fontWeight: 500 }}>
                                    {d.deck}{' '}
                                    <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>
                                      ({d.tournaments}x)
                                    </span>
                                  </span>
                                  <span className="tabular" style={{ color: 'var(--text-muted)' }}>
                                    {fmtRecord(d.wins, d.losses, d.draws)}{' '}
                                    <b style={{ color: getBarColor(d.winrate) }}>{fmtPct(d.winrate)}</b>
                                  </span>
                                </div>
                              ))}
                            </div>

                            <div>
                              <div className="card-title" style={{ marginBottom: 6 }}>
                                Scontri diretti (Head-to-Head)
                              </div>
                              {p.h2h.length === 0 ? (
                                <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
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
                                        borderBottom: '1px solid var(--border)',
                                      }}
                                    >
                                      <span style={{ fontWeight: 500 }}>vs {opp.opponent}</span>
                                      <span className="tabular" style={{ color: 'var(--text-muted)' }}>
                                        {fmtRecord(opp.w, opp.l, opp.d)}{' '}
                                        <b style={{ color: getBarColor(opp.winrate) }}>{fmtPct(opp.winrate)}</b>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          <div>
                            <div className="card-title" style={{ marginBottom: 6 }}>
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
                                    borderBottom: '1px solid var(--border)',
                                  }}
                                >
                                  <span>
                                    <b>{h.tournamentName}</b>{' '}
                                    <span style={{ color: 'var(--text-subtle)' }}>({h.date})</span>
                                  </span>
                                  <span className="tabular" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span className="badge badge--neutral">{h.deck}</span>
                                    <span>{fmtRecord(h.wins, h.losses, h.draws)}</span>
                                    <b style={{ color: 'var(--primary-accent)' }}>{h.pts}pt</b>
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
            </Card>
          </div>
        )}
      </main>
    </div>
  )
}

function SummaryPill({ label, value, color = 'var(--text)' }) {
  return (
    <div className="summary-pill">
      <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{label}:</span>
      <b className="tabular" style={{ color }}>
        {value}
      </b>
    </div>
  )
}
