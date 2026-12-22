import { getWeekStart } from './swiss.js'

const normalizeText = (value, fallback = '') => {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed || fallback
}

export function filterLeaderboardBySeason(leaderboard = [], season = null) {
  if (!season) return leaderboard
  return leaderboard.filter(
    r => r.week_start >= season.start_date && r.week_start <= season.end_date
  )
}

export function filterTournamentsBySeason(tournaments = [], season = null) {
  const finished = tournaments.filter(t => t && t.finished === true)
  if (!season) return finished
  return finished.filter(t => {
    if (!t.date) return false
    const w = getWeekStart(t.date)
    return w >= season.start_date && w <= season.end_date
  })
}

export function calcSeasonStandings(leaderboardRows = []) {
  const best = {}
  leaderboardRows.forEach(r => {
    const key = `${r.player_name}|${r.week_start}`
    if (!best[key] || (Number(r.pts) || 0) > (Number(best[key].pts) || 0)) {
      best[key] = r
    }
  })

  const weeklyBestRows = Object.values(best)
  const weeks = [...new Set(weeklyBestRows.map(r => r.week_start))].sort().reverse()

  const totals = {}
  weeklyBestRows.forEach(r => {
    const name = r.player_name
    if (!totals[name]) {
      totals[name] = { name, total: 0, count: 0 }
    }
    totals[name].total += Number(r.pts) || 0
    totals[name].count += 1
  })

  const standings = Object.values(totals)
    .map(p => ({
      ...p,
      avgPts: p.count > 0 ? p.total / p.count : 0,
    }))
    .sort((a, b) => b.total - a.total || b.avgPts - a.avgPts || a.name.localeCompare(b.name))

  return { standings, weeks, weeklyBestRows }
}

export function calcDeckStats(leaderboardRows = []) {
  const totalEntries = leaderboardRows.length
  const deckMap = {}

  leaderboardRows.forEach(r => {
    const deck = normalizeText(r.deck, 'Unknown')
    const player = normalizeText(r.player_name, 'Unknown')
    const wins = Number(r.wins) || 0
    const losses = Number(r.losses) || 0
    const draws = Number(r.draws) || 0
    const games = wins + losses + draws

    if (!deckMap[deck]) {
      deckMap[deck] = {
        deck,
        entries: 0,
        games: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        pilotsMap: {},
      }
    }

    const d = deckMap[deck]
    d.entries += 1
    d.games += games
    d.wins += wins
    d.losses += losses
    d.draws += draws

    if (!d.pilotsMap[player]) {
      d.pilotsMap[player] = {
        name: player,
        entries: 0,
        games: 0,
        wins: 0,
        losses: 0,
        draws: 0,
      }
    }

    const pilot = d.pilotsMap[player]
    pilot.entries += 1
    pilot.games += games
    pilot.wins += wins
    pilot.losses += losses
    pilot.draws += draws
  })

  return Object.values(deckMap)
    .map(d => {
      const pilots = Object.values(d.pilotsMap)
        .map(p => ({
          ...p,
          winrate: p.games > 0 ? p.wins / p.games : 0,
        }))
        .sort((a, b) => b.games - a.games || b.winrate - a.winrate || a.name.localeCompare(b.name))

      return {
        deck: d.deck,
        entries: d.entries,
        metashare: totalEntries > 0 ? d.entries / totalEntries : 0,
        games: d.games,
        wins: d.wins,
        losses: d.losses,
        draws: d.draws,
        winrate: d.games > 0 ? d.wins / d.games : 0,
        pilots,
        topPilot: pilots[0]?.name || null,
      }
    })
    .sort((a, b) => b.games - a.games || b.entries - a.entries || b.winrate - a.winrate || a.deck.localeCompare(b.deck))
}

export function buildMatchRecords(finishedTournaments = [], entries = [], results = []) {
  const tournamentById = new Map()
  finishedTournaments.forEach(t => {
    if (t && t.finished === true) {
      tournamentById.set(t.id, t)
    }
  })

  const deckLookup = new Map()
  entries.forEach(e => {
    if (!e || !tournamentById.has(e.tournament_id)) return
    const playerName = normalizeText(e.player_name)
    if (!playerName) return
    const deck = normalizeText(e.deck, 'Unknown')
    deckLookup.set(`${e.tournament_id}|${playerName}`, deck)
  })

  const records = []
  results.forEach(r => {
    if (!r || r.bye || !r.p1 || !r.p2) return
    const t = tournamentById.get(r.tournament_id)
    if (!t) return

    const p1 = normalizeText(r.p1)
    const p2 = normalizeText(r.p2)
    if (!p1 || !p2) return

    const deck1 = deckLookup.get(`${r.tournament_id}|${p1}`) || 'Unknown'
    const deck2 = deckLookup.get(`${r.tournament_id}|${p2}`) || 'Unknown'

    records.push({
      id: r.id,
      tournamentId: r.tournament_id,
      tournamentName: t.name,
      date: t.date,
      round: r.round,
      p1,
      p2,
      deck1,
      deck2,
      s1: Number(r.s1) || 0,
      s2: Number(r.s2) || 0,
    })
  })

  return records
}

function updateMatchupBucket(bucket, ownScore, oppScore, match, perspective) {
  bucket.gw += ownScore
  bucket.gl += oppScore
  if (ownScore > oppScore) bucket.w += 1
  else if (oppScore > ownScore) bucket.l += 1
  else bucket.d += 1
  bucket.total += 1
  if (bucket.matches) {
    bucket.matches.push({ ...match, perspective })
  }
}

export function calcWinrateMatrix(matchRecords = [], options = {}) {
  const { includeUnknown = false, maxDecks = 12, minMatches = 1 } = options

  const filteredMatches = includeUnknown
    ? matchRecords
    : matchRecords.filter(m => m.deck1 !== 'Unknown' && m.deck2 !== 'Unknown')

  // Count matches per deck (both mirror and non-mirror) for ranking/filtering
  const deckCounts = {}
  filteredMatches.forEach(m => {
    if (m.deck1 === m.deck2) {
      deckCounts[m.deck1] = (deckCounts[m.deck1] || 0) + 1
    } else {
      deckCounts[m.deck1] = (deckCounts[m.deck1] || 0) + 1
      deckCounts[m.deck2] = (deckCounts[m.deck2] || 0) + 1
    }
  })

  const allRankedDecks = Object.entries(deckCounts)
    .filter(([, count]) => count >= minMatches)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([deck]) => deck)

  const allDecksCount = Object.keys(deckCounts).length
  const selectedDecks = maxDecks > 0 ? allRankedDecks.slice(0, maxDecks) : allRankedDecks
  const selectedSet = new Set(selectedDecks)

  // Initialize matrix cells
  const cells = {}
  selectedDecks.forEach(rowDeck => {
    cells[rowDeck] = {}
    selectedDecks.forEach(colDeck => {
      cells[rowDeck][colDeck] = {
        w: 0,
        l: 0,
        d: 0,
        total: 0,
        gw: 0,
        gl: 0,
        winrate: null,
        isMirror: rowDeck === colDeck,
        matches: [],
      }
    })
  })

  // Track aggregate non-mirror totals and all matchups across ALL opponents in filteredMatches
  const totals = {}
  const fullMatchupMap = {}

  const ensureDeckAggregate = deck => {
    if (!totals[deck]) {
      totals[deck] = { w: 0, l: 0, d: 0, total: 0, gw: 0, gl: 0, winrate: null }
    }
    if (!fullMatchupMap[deck]) {
      fullMatchupMap[deck] = {}
    }
  }

  const ensureMatchupEntry = (deck, opp) => {
    ensureDeckAggregate(deck)
    if (!fullMatchupMap[deck][opp]) {
      fullMatchupMap[deck][opp] = { opponent: opp, w: 0, l: 0, d: 0, total: 0, gw: 0, gl: 0, winrate: null }
    }
    return fullMatchupMap[deck][opp]
  }

  filteredMatches.forEach(m => {
    const { deck1, deck2, s1, s2 } = m

    if (deck1 === deck2) {
      ensureDeckAggregate(deck1)
      if (selectedSet.has(deck1)) {
        const mirrorCell = cells[deck1][deck1]
        mirrorCell.total += 1
        mirrorCell.matches.push({ ...m, perspective: 'mirror' })
      }
      return
    }

    // Aggregate non-mirror totals across all opponents in filteredMatches
    ensureDeckAggregate(deck1)
    ensureDeckAggregate(deck2)
    updateMatchupBucket(totals[deck1], s1, s2, m, 'p1')
    updateMatchupBucket(totals[deck2], s2, s1, m, 'p2')

    const mu1 = ensureMatchupEntry(deck1, deck2)
    const mu2 = ensureMatchupEntry(deck2, deck1)
    updateMatchupBucket(mu1, s1, s2, m, 'p1')
    updateMatchupBucket(mu2, s2, s1, m, 'p2')

    // Populate matrix cell if both decks are in selectedDecks
    if (selectedSet.has(deck1) && selectedSet.has(deck2)) {
      updateMatchupBucket(cells[deck1][deck2], s1, s2, m, 'p1')
      updateMatchupBucket(cells[deck2][deck1], s2, s1, m, 'p2')
    }
  })

  // Compute winrates
  selectedDecks.forEach(rowDeck => {
    selectedDecks.forEach(colDeck => {
      const cell = cells[rowDeck][colDeck]
      cell.winrate = cell.total > 0 && !cell.isMirror ? cell.w / cell.total : null
    })
  })

  Object.values(totals).forEach(t => {
    t.winrate = t.total > 0 ? t.w / t.total : null
  })

  const deckMatchups = {}
  Object.entries(fullMatchupMap).forEach(([deck, oppMap]) => {
    deckMatchups[deck] = Object.values(oppMap)
      .map(mu => ({
        ...mu,
        winrate: mu.total > 0 ? mu.w / mu.total : null,
      }))
      .sort((a, b) => (b.winrate ?? -1) - (a.winrate ?? -1) || b.total - a.total || a.opponent.localeCompare(b.opponent))
  })

  return {
    decks: selectedDecks,
    cells,
    totals,
    deckMatchups,
    totalMatchesCount: filteredMatches.length,
    allDecksCount,
  }
}

export function calcPlayerStats(leaderboardRows = [], matchRecords = [], tournamentsById = new Map()) {
  const getTournament = id => {
    if (!id || !tournamentsById) return null
    if (tournamentsById instanceof Map) return tournamentsById.get(id) || null
    return tournamentsById[id] || null
  }

  const playerMap = {}

  const ensurePlayer = name => {
    if (!playerMap[name]) {
      playerMap[name] = {
        name,
        games: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        pts: 0,
        tournaments: 0,
        decksMap: {},
        history: [],
        h2hMap: {},
      }
    }
    return playerMap[name]
  }

  leaderboardRows.forEach(r => {
    const name = normalizeText(r.player_name)
    if (!name) return
    const p = ensurePlayer(name)
    const deck = normalizeText(r.deck, 'Unknown')
    const wins = Number(r.wins) || 0
    const losses = Number(r.losses) || 0
    const draws = Number(r.draws) || 0
    const pts = Number(r.pts) || 0
    const games = wins + losses + draws

    p.games += games
    p.wins += wins
    p.losses += losses
    p.draws += draws
    p.pts += pts
    p.tournaments += 1

    if (!p.decksMap[deck]) {
      p.decksMap[deck] = { deck, tournaments: 0, games: 0, wins: 0, losses: 0, draws: 0 }
    }
    const d = p.decksMap[deck]
    d.tournaments += 1
    d.games += games
    d.wins += wins
    d.losses += losses
    d.draws += draws

    const t = getTournament(r.tournament_id)
    p.history.push({
      tournamentId: r.tournament_id || null,
      tournamentName: t ? t.name : 'Punteggio storico',
      date: t ? t.date : r.week_start,
      weekStart: r.week_start,
      deck,
      pts,
      wins,
      losses,
      draws,
    })
  })

  // Compute Head-to-Head from matchRecords (only for players present in leaderboardRows)
  const leaderboardPlayers = new Set(Object.keys(playerMap))
  matchRecords.forEach(m => {
    const { p1, p2, s1, s2 } = m
    if (!p1 || !p2 || p1 === p2) return

    const updateH2H = (playerName, oppName, ownScore, oppScore) => {
      if (!leaderboardPlayers.has(playerName)) return
      const p = playerMap[playerName]
      if (!p.h2hMap[oppName]) {
        p.h2hMap[oppName] = { opponent: oppName, w: 0, l: 0, d: 0, total: 0 }
      }
      const h = p.h2hMap[oppName]
      if (ownScore > oppScore) h.w += 1
      else if (oppScore > ownScore) h.l += 1
      else h.d += 1
      h.total += 1
    }

    updateH2H(p1, p2, s1, s2)
    updateH2H(p2, p1, s2, s1)
  })

  return Object.values(playerMap)
    .map(p => {
      const decks = Object.values(p.decksMap)
        .map(d => ({
          ...d,
          winrate: d.games > 0 ? d.wins / d.games : 0,
        }))
        .sort((a, b) => b.games - a.games || b.tournaments - a.tournaments || a.deck.localeCompare(b.deck))

      const mainDeckObj = decks.find(d => d.deck !== 'Unknown') || decks[0]
      const h2h = Object.values(p.h2hMap)
        .map(h => ({
          ...h,
          winrate: h.total > 0 ? h.w / h.total : 0,
        }))
        .sort((a, b) => b.total - a.total || b.winrate - a.winrate || a.opponent.localeCompare(b.opponent))

      const history = [...p.history].sort((a, b) => {
        const da = a.date || a.weekStart || ''
        const db = b.date || b.weekStart || ''
        return db.localeCompare(da)
      })

      return {
        name: p.name,
        games: p.games,
        wins: p.wins,
        losses: p.losses,
        draws: p.draws,
        pts: p.pts,
        tournaments: p.tournaments,
        avgPts: p.tournaments > 0 ? p.pts / p.tournaments : 0,
        winrate: p.games > 0 ? p.wins / p.games : 0,
        decks,
        mainDeck: mainDeckObj ? mainDeckObj.deck : 'Unknown',
        history,
        h2h,
      }
    })
    .sort((a, b) => b.games - a.games || b.winrate - a.winrate || a.name.localeCompare(b.name))
}

export function calcTournamentSummaries(finishedTournaments = [], leaderboardRows = []) {
  const byTournament = {}
  leaderboardRows.forEach(r => {
    if (!r.tournament_id) return
    if (!byTournament[r.tournament_id]) {
      byTournament[r.tournament_id] = []
    }
    byTournament[r.tournament_id].push(r)
  })

  return finishedTournaments
    .filter(t => t && t.finished === true)
    .slice()
    .sort((a, b) => {
      const dateCmp = (b.date || '').localeCompare(a.date || '')
      if (dateCmp !== 0) return dateCmp
      return (b.created_at || '').localeCompare(a.created_at || '')
    })
    .map(t => {
      const standings = (byTournament[t.id] || [])
        .slice()
        .sort((a, b) => (Number(b.pts) || 0) - (Number(a.pts) || 0) || (Number(b.wins) || 0) - (Number(a.wins) || 0))
      return {
        ...t,
        standings,
        playersCount: standings.length,
        winner: standings[0] || null,
      }
    })
}
