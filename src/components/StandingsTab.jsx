import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabase'
import { useTheme } from '../hooks/useTheme'
import { useFeedback } from '../hooks/useFeedback'
import { getChartThemeOptions } from '../utils'
import { Card, Row, Btn, Empty } from './ui'
import { Bar } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from 'chart.js'

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip)

export default function StandingsTab() {
  const { isDark } = useTheme()
  const { showToast, confirmDialog } = useFeedback()
  const chartColors = getChartThemeOptions(isDark)

  const [data, setData] = useState([])
  const [weeks, setWeeks] = useState([])
  const [weekFilter, setWeekFilter] = useState('all')
  const [renamingPlayer, setRenamingPlayer] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [seasons, setSeasons] = useState([])
  const [activeSeason, setActiveSeason] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function loadSeasons() {
      const { data: sData } = await supabase
        .from('seasons')
        .select('*')
        .order('start_date', { ascending: false })
      if (cancelled) return
      const list = sData || []
      setSeasons(list)
      const current = list.find(s => s.active)
      if (current) setActiveSeason(current.id)
    }

    loadSeasons()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadData() {
      let query = supabase.from('leaderboard').select('*')
      if (activeSeason) {
        const s = seasons.find(x => String(x.id) === String(activeSeason))
        if (s) {
          query = query.gte('week_start', s.start_date).lte('week_start', s.end_date)
        }
      }
      const { data: rowsData } = await query
      if (cancelled || !rowsData) return
      const best = {}
      rowsData.forEach(r => {
        const key = `${r.player_name}|${r.week_start}`
        if (!best[key] || r.pts > best[key].pts) best[key] = r
      })
      const rows = Object.values(best)
      setData(rows)
      setWeeks([...new Set(rows.map(r => r.week_start))].sort().reverse())
    }

    loadData()
    return () => {
      cancelled = true
    }
  }, [activeSeason, seasons, reloadKey])

  const startRename = name => {
    setRenamingPlayer(name)
    setRenameValue(name)
  }

  const confirmRename = async () => {
    const oldName = renamingPlayer
    const newName = renameValue.trim()
    if (!newName || newName === oldName) {
      setRenamingPlayer(null)
      return
    }
    const ok = await confirmDialog({
      title: 'Rinomina giocatore',
      message: `Rinominare "${oldName}" in "${newName}" in tutta la classifica e lo storico dei tornei?`,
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
    setReloadKey(k => k + 1)
    showToast(`Giocatore rinominato in "${newName}"`, 'success')
  }

  const { sorted, weekData, top5 } = useMemo(() => {
    const seasonTotals = {}
    data.forEach(r => {
      if (!seasonTotals[r.player_name]) {
        seasonTotals[r.player_name] = { name: r.player_name, total: 0, count: 0 }
      }
      seasonTotals[r.player_name].total += r.pts
      seasonTotals[r.player_name].count += 1
    })
    const sortedList = Object.values(seasonTotals).sort((a, b) => b.total - a.total)
    const weekly =
      weekFilter !== 'all'
        ? data.filter(r => r.week_start === weekFilter).sort((a, b) => b.pts - a.pts)
        : []
    return {
      sorted: sortedList,
      weekData: weekly,
      top5: sortedList.slice(0, 5),
    }
  }, [data, weekFilter])

  const selectedSeasonObj = seasons.find(x => String(x.id) === String(activeSeason))

  return (
    <div>
      <Card
        title="Stagione"
        extra={
          <select
            className="select select--sm"
            value={activeSeason || ''}
            onChange={e => {
              setActiveSeason(e.target.value || null)
              setWeekFilter('all')
            }}
          >
            <option value="">Tutte le stagioni</option>
            {seasons.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        }
      >
        {selectedSeasonObj ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>
              {selectedSeasonObj.name} · {selectedSeasonObj.start_date} → {selectedSeasonObj.end_date}
            </span>
            {selectedSeasonObj.active && <span className="badge badge--success">in corso</span>}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Mostro tutti i tornei di tutte le stagioni.
          </div>
        )}
      </Card>

      <Card
        title="Classifica"
        extra={
          <select
            className="select select--sm"
            value={weekFilter}
            onChange={e => setWeekFilter(e.target.value)}
          >
            <option value="all">Stagione</option>
            {weeks.map(w => (
              <option key={w} value={w}>
                Sett. {w}
              </option>
            ))}
          </select>
        }
      >
        {weekFilter === 'all' ? (
          sorted.length === 0 ? (
            <Empty />
          ) : (
            sorted.map((p, i) => (
              <Row key={p.name}>
                <span style={{ minWidth: 26, textAlign: 'center', color: i < 3 ? 'var(--warning)' : 'var(--text-muted)', fontSize: 13 }}>
                  {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}
                </span>
                {renamingPlayer === p.name ? (
                  <div style={{ flex: 1, display: 'flex', gap: 6 }}>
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
                    <Btn sm onClick={() => setRenamingPlayer(null)}>
                      ✕
                    </Btn>
                  </div>
                ) : (
                  <span style={{ flex: 1, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 4 }}>
                    {p.name}
                    <button
                      type="button"
                      className="icon-edit-btn"
                      onClick={() => startRename(p.name)}
                      title="Rinomina giocatore"
                    >
                      ✎
                    </button>
                  </span>
                )}
                <span className="tabular" style={{ color: 'var(--primary-accent)', fontWeight: 600 }}>
                  {p.total}pt
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.count} sett.</span>
              </Row>
            ))
          )
        ) : weekData.length === 0 ? (
          <Empty />
        ) : (
          weekData.map((p, i) => (
            <Row key={p.id}>
              <span style={{ minWidth: 26, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                {i + 1}
              </span>
              <span style={{ flex: 1, fontWeight: 500 }}>{p.player_name}</span>
              <span className="badge badge--neutral">{p.deck}</span>
              <span className="tabular" style={{ color: 'var(--primary-accent)', fontWeight: 600 }}>
                {p.pts}pt
              </span>
            </Row>
          ))
        )}
      </Card>

      {top5.length > 0 && (
        <Card title="Top 5 — punti stagione">
          <div style={{ height: 210 }}>
            <Bar
              data={{
                labels: top5.map(p => p.name),
                datasets: [
                  {
                    label: 'Punti',
                    data: top5.map(p => p.total),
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
    </div>
  )
}
