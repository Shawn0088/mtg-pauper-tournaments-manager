import { useState, useEffect } from 'react'
import { supabase } from '../supabase'

function dedupeMostFrequent(values, { excludeUnknown = false } = {}) {
  const groups = new Map()

  values.forEach(raw => {
    if (typeof raw !== 'string') return
    const trimmed = raw.trim()
    if (!trimmed) return
    const lower = trimmed.toLowerCase()
    if (excludeUnknown && lower === 'unknown') return

    let variants = groups.get(lower)
    if (!variants) {
      variants = new Map()
      groups.set(lower, variants)
    }
    variants.set(trimmed, (variants.get(trimmed) || 0) + 1)
  })

  const result = []
  groups.forEach(variants => {
    let best = ''
    let bestCount = -1
    variants.forEach((count, label) => {
      if (count > bestCount) {
        best = label
        bestCount = count
      }
    })
    if (best) result.push(best)
  })

  return result.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }))
}

export function useAutocompleteData() {
  const [data, setData] = useState({
    playerSuggestions: [],
    deckSuggestions: [],
  })

  useEffect(() => {
    let cancelled = false

    async function load() {
      const [lbRes, tRes, eRes] = await Promise.all([
        supabase.from('leaderboard').select('player_name, deck'),
        supabase.from('tournaments').select('id').eq('finished', true),
        supabase.from('entries').select('tournament_id, player_name, deck'),
      ])

      if (cancelled) return

      const finishedIds = new Set((tRes.data || []).map(t => t.id))
      const lbRows = lbRes.data || []
      const safeEntries = (eRes.data || []).filter(e => finishedIds.has(e.tournament_id))

      const allPlayers = [
        ...lbRows.map(r => r.player_name),
        ...safeEntries.map(e => e.player_name),
      ]
      const allDecks = [
        ...lbRows.map(r => r.deck),
        ...safeEntries.map(e => e.deck),
      ]

      setData({
        playerSuggestions: dedupeMostFrequent(allPlayers),
        deckSuggestions: dedupeMostFrequent(allDecks, { excludeUnknown: true }),
      })
    }

    load()
    return () => {
      cancelled = true
    }
  }, [])

  return data
}
