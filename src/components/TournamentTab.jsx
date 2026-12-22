import { useState, useEffect, useMemo, useRef } from 'react'
import { useTournament } from '../hooks/useTournament'
import { useFeedback } from '../hooks/useFeedback'
import { useAutocompleteData } from '../hooks/useAutocompleteData'
import { calcStandings } from '../swiss'
import { Card, Row, Btn, PageLoader, SuggestionLists } from './ui'
import {
  DndContext,
  useDraggable,
  useDroppable,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'

const buildDeckInputs = list => {
  const init = {}
  list.forEach(e => {
    init[e.player_name] = e.deck && e.deck !== 'Unknown' ? e.deck : ''
  })
  return init
}

export default function TournamentTab() {
  const {
    tournaments,
    active,
    setActive,
    loading,
    createTournament,
    addEntry,
    removeEntry,
    updateEntryDeck,
    getEntries,
    getResults,
    startRound,
    submitResult,
    finishTournament,
    rewindToRound,
    deleteTournament,
    renamePlayer,
    swapPlayers,
  } = useTournament()
  const { showToast, confirmDialog } = useFeedback()
  const { playerSuggestions, deckSuggestions } = useAutocompleteData()

  const [newName, setNewName] = useState('')
  const [playerInput, setPlayerInput] = useState('')
  const [deckInput, setDeckInput] = useState('')
  const [entries, setEntries] = useState([])
  const [results, setResults] = useState([])
  const [editMode, setEditMode] = useState(true)
  const [deckInputs, setDeckInputs] = useState({})
  const [renamingPlayer, setRenamingPlayer] = useState(null)
  const [renamePlayerValue, setRenamePlayerValue] = useState('')
  const [dragEnabled, setDragEnabled] = useState(false)
  const renamingLockRef = useRef(false)

  const activeTournament = useMemo(
    () => tournaments.find(x => x.id === active) || null,
    [active, tournaments]
  )

  useEffect(() => {
    if (!active) return
    let cancelled = false

    async function loadActive() {
      const [eData, rData] = await Promise.all([getEntries(active), getResults(active)])
      if (cancelled) return
      setEntries(eData)
      setDeckInputs(buildDeckInputs(eData))
      setResults(rData)
    }

    loadActive()
    return () => {
      cancelled = true
    }
  }, [active, getEntries, getResults])

  const startRenamePlayer = name => {
    renamingLockRef.current = false
    setRenamingPlayer(name)
    setRenamePlayerValue(name)
  }

  const confirmRenamePlayer = async () => {
    if (!renamingPlayer || renamingLockRef.current) return
    renamingLockRef.current = true
    const oldName = renamingPlayer
    const newNameTrimmed = renamePlayerValue.trim()
    setRenamingPlayer(null)

    if (!newNameTrimmed || newNameTrimmed === oldName) {
      renamingLockRef.current = false
      return
    }
    if (entries.some(e => e.player_name === newNameTrimmed)) {
      showToast('Esiste già un giocatore con questo nome in questo torneo.', 'error')
      renamingLockRef.current = false
      return
    }

    await renamePlayer(active, oldName, newNameTrimmed)
    setDeckInputs(prev => {
      const next = { ...prev }
      if (next[oldName] !== undefined) {
        next[newNameTrimmed] = next[oldName]
        delete next[oldName]
      }
      return next
    })
    const [eData, rData] = await Promise.all([getEntries(active), getResults(active)])
    setEntries(eData)
    setResults(rData)
    showToast(`Giocatore rinominato in "${newNameTrimmed}"`, 'success')
    renamingLockRef.current = false
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } })
  )

  const handleDragEnd = async event => {
    const { active: dragged, over } = event
    if (!over || dragged.id === over.id) return

    const [fromId, fromField] = dragged.id.split('|')
    const [toId, toField] = over.id.split('|')
    if (fromId === toId) return

    const fromPairing = results.find(r => String(r.id) === fromId)
    const toPairing = results.find(r => String(r.id) === toId)
    if (!fromPairing || !toPairing) return

    const nameFrom = fromPairing[fromField]
    const nameTo = toPairing[toField]

    await swapPlayers(fromPairing.id, fromField, toPairing.id, toField, nameFrom, nameTo)
    const rData = await getResults(active)
    setResults(rData)
    showToast('Pairing aggiornati', 'info')
  }

  const handleDelete = async (id, name) => {
    const ok = await confirmDialog({
      title: 'Elimina torneo',
      message: `Eliminare definitivamente "${name}"? Verranno rimossi anche tutti i punteggi e le statistiche legate a questo torneo dalla classifica.`,
      confirmLabel: 'Elimina',
      danger: true,
    })
    if (!ok) return
    const deleted = await deleteTournament(id)
    if (deleted) showToast(`Torneo "${name}" eliminato`, 'success')
    else showToast('Errore durante l\'eliminazione del torneo', 'error')
  }

  const handleCreate = async () => {
    if (!newName.trim()) return
    const created = await createTournament(newName.trim())
    if (created) {
      setNewName('')
      setEditMode(true)
      showToast(`Torneo "${created.name}" creato`, 'success')
    } else {
      showToast('Errore durante la creazione del torneo', 'error')
    }
  }

  const handleAddPlayer = async () => {
    if (!playerInput.trim() || !active) return
    await addEntry(active, playerInput.trim(), deckInput.trim() || 'Unknown')
    const eData = await getEntries(active)
    setEntries(eData)
    setDeckInputs(buildDeckInputs(eData))
    setPlayerInput('')
    setDeckInput('')
  }

  const handleRemovePlayer = async playerName => {
    await removeEntry(active, playerName)
    const eData = await getEntries(active)
    setEntries(eData)
    setDeckInputs(buildDeckInputs(eData))
  }

  const handleStartRound = async () => {
    await startRound(active)
    const rData = await getResults(active)
    setResults(rData)
    showToast(`Round ${currentRound + 1} generato!`, 'success')
  }

  const handleResult = async (id, s1, s2) => {
    await submitResult(id, s1, s2)
    setResults(prev => prev.map(r => (r.id === id ? { ...r, s1, s2 } : r)))
  }

  const handleRewind = async roundNum => {
    const ok = await confirmDialog({
      title: `Torna al Round ${roundNum}`,
      message: `Tornare al Round ${roundNum}? I round successivi verranno eliminati e potrai generare nuovi pairing.`,
      confirmLabel: 'Ripristina round',
      danger: true,
    })
    if (!ok) return
    await rewindToRound(active, roundNum)
    const rData = await getResults(active)
    setResults(rData)
    showToast(`Torneo riportato al Round ${roundNum}`, 'info')
  }

  const handleFinishWithDecks = async () => {
    for (const e of entries) {
      const deck = (deckInputs[e.player_name] || '').trim() || 'Unknown'
      if (deck !== e.deck) await updateEntryDeck(active, e.player_name, deck)
    }
    await finishTournament(active)
    const eData = await getEntries(active)
    setEntries(eData)
    setDeckInputs(buildDeckInputs(eData))
    showToast('Classifica salvata e torneo concluso!', 'success')
  }

  const t = activeTournament
  const currentRound = t?.rounds || 0

  if (loading && tournaments.length === 0) {
    return <PageLoader text="Caricamento tornei..." />
  }

  if (!active) {
    return (
      <div>
        <Card title="Nuovo torneo">
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Nome torneo"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleCreate()}
              style={{ flex: 1 }}
            />
            <Btn primary onClick={handleCreate}>
              Crea
            </Btn>
          </div>
        </Card>

        {tournaments.length > 0 && (
          <Card title="Tornei">
            {tournaments.slice(0, 8).map(x => (
              <Row key={x.id}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{x.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    <span>
                      {x.date} · round {x.rounds}
                    </span>
                    {x.finished ? (
                      <span className="badge badge--success">concluso</span>
                    ) : (
                      <span className="badge badge--primary">in corso</span>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {x.finished ? (
                    <>
                      <Btn sm onClick={() => { setActive(x.id); setEditMode(false) }}>
                        Vedi
                      </Btn>
                      <Btn sm onClick={() => { setActive(x.id); setEditMode(true) }}>
                        Modifica
                      </Btn>
                    </>
                  ) : (
                    <Btn sm onClick={() => { setActive(x.id); setEditMode(true) }}>
                      Riprendi
                    </Btn>
                  )}
                  <Btn sm danger onClick={() => handleDelete(x.id, x.name)} title="Elimina torneo">
                    🗑
                  </Btn>
                </div>
              </Row>
            ))}
          </Card>
        )}
      </div>
    )
  }

  return (
    <div>
      <SuggestionLists
        players={playerSuggestions}
        decks={deckSuggestions}
        playerListId="tourney-player-list"
        deckListId="tourney-deck-list"
      />

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{t?.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {t?.date} · Round {currentRound} · {entries.length} giocatori
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {t?.finished && (
              <Btn sm onClick={() => setEditMode(m => !m)}>
                {editMode ? 'Sola lettura' : 'Modifica'}
              </Btn>
            )}
            <Btn sm onClick={() => setActive(null)}>
              ← Torna
            </Btn>
          </div>
        </div>
      </Card>

      {currentRound === 0 && (
        <Card title="Giocatori">
          <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
            <input
              className="input"
              list="tourney-player-list"
              placeholder="Nome"
              value={playerInput}
              onChange={e => setPlayerInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddPlayer()}
              style={{ flex: '2 1 130px' }}
            />
            <input
              className="input"
              list="tourney-deck-list"
              placeholder="Mazzo (opzionale)"
              value={deckInput}
              onChange={e => setDeckInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddPlayer()}
              style={{ flex: '2 1 130px' }}
            />
            <Btn primary onClick={handleAddPlayer}>
              Add
            </Btn>
          </div>
          {entries.map(e => (
            <Row key={e.id}>
              <div style={{ flex: 1 }}>
                {renamingPlayer === e.player_name ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input input--sm"
                      value={renamePlayerValue}
                      onChange={ev => setRenamePlayerValue(ev.target.value)}
                      onKeyDown={ev => ev.key === 'Enter' && confirmRenamePlayer()}
                      onBlur={confirmRenamePlayer}
                      autoFocus
                      style={{ flex: 1 }}
                    />
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 500 }}>{e.player_name}</span>
                    <button
                      type="button"
                      className="icon-edit-btn"
                      onClick={() => startRenamePlayer(e.player_name)}
                      title="Rinomina giocatore"
                    >
                      ✎
                    </button>
                    <span className="badge badge--neutral">{e.deck}</span>
                  </div>
                )}
              </div>
              <Btn sm danger onClick={() => handleRemovePlayer(e.player_name)}>
                ✕
              </Btn>
            </Row>
          ))}
          {entries.length >= 2 && (
            <Btn primary onClick={handleStartRound} style={{ width: '100%', marginTop: 12 }}>
              Inizia Round 1 ({entries.length} giocatori)
            </Btn>
          )}
        </Card>
      )}

      {!editMode && t?.finished && (
        <>
          <Card title="Classifica finale">
            {calcStandings(entries.map(e => e.player_name), results).map((p, i) => (
              <Row key={p.name}>
                <span style={{ minWidth: 24, color: i < 2 ? 'var(--warning)' : 'var(--text-muted)', fontSize: 13, fontWeight: 600 }}>
                  {i + 1}
                </span>
                <span style={{ flex: 1, fontWeight: 500 }}>{p.name}</span>
                <span className="tabular" style={{ fontSize: 13, color: 'var(--primary-accent)', fontWeight: 600 }}>
                  {p.pts}pt
                </span>
                <span className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {(p.omw * 100).toFixed(0)}% OMW
                </span>
                <span className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {(p.gwp * 100).toFixed(0)}% GW
                </span>
              </Row>
            ))}
          </Card>
          {Array.from({ length: currentRound }, (_, i) => i + 1).map(roundNum => (
            <Card key={roundNum} title={`Round ${roundNum}`}>
              {results
                .filter(r => r.round === roundNum)
                .map(p => (
                  <div key={p.id} className={`pairing-row ${p.bye ? 'is-bye' : ''}`}>
                    <span style={{ flex: 1 }}>{p.p1}</span>
                    {p.bye ? (
                      <span className="badge badge--success">BYE 2-0</span>
                    ) : (
                      <>
                        <span className="tabular" style={{ fontWeight: 600 }}>
                          {p.s1} - {p.s2}
                        </span>
                        <span style={{ flex: 1, textAlign: 'right' }}>{p.p2}</span>
                      </>
                    )}
                  </div>
                ))}
            </Card>
          ))}
        </>
      )}

      {editMode && currentRound > 0 && (
        <Card title="Giocatori & Mazzi">
          <p className="card-desc">Correggi nomi (✎) e inserisci i mazzi giocati da ciascuno.</p>
          {entries.map(e => (
            <div key={e.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0' }}>
              {renamingPlayer === e.player_name ? (
                <input
                  className="input input--sm"
                  value={renamePlayerValue}
                  onChange={ev => setRenamePlayerValue(ev.target.value)}
                  onKeyDown={ev => ev.key === 'Enter' && confirmRenamePlayer()}
                  onBlur={confirmRenamePlayer}
                  autoFocus
                  style={{ flex: 1, fontWeight: 500 }}
                />
              ) : (
                <span style={{ flex: 1, fontWeight: 500, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {e.player_name}
                  <button
                    type="button"
                    className="icon-edit-btn"
                    onClick={() => startRenamePlayer(e.player_name)}
                    title="Rinomina giocatore"
                  >
                    ✎
                  </button>
                </span>
              )}
              <input
                className="input input--sm"
                list="tourney-deck-list"
                placeholder="Mazzo"
                value={deckInputs[e.player_name] ?? ''}
                onChange={ev => setDeckInputs(prev => ({ ...prev, [e.player_name]: ev.target.value }))}
                style={{ flex: 1 }}
              />
            </div>
          ))}
        </Card>
      )}

      {editMode &&
        currentRound > 0 &&
        Array.from({ length: currentRound }, (_, i) => i + 1).map(roundNum => {
          const pairings = results.filter(r => r.round === roundNum)
          const isLast = roundNum === currentRound
          return (
            <Card
              key={roundNum}
              title={`Round ${roundNum}`}
              extra={!isLast ? <Btn sm onClick={() => handleRewind(roundNum)}>Correggi da qui</Btn> : null}
            >
              {isLast && (
                <p style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 8 }}>
                  Trascina un nome (⠿) su un altro per scambiare i giocatori tra i pairing.
                </p>
              )}
              {isLast ? (
                dragEnabled ? (
                  <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
                    {pairings.map(p => (
                      <div key={p.id} className={`pairing-row ${p.bye ? 'is-bye' : ''}`}>
                        <div style={{ flex: 1 }}>
                          <DroppableSlot id={`${p.id}|p1`}>
                            <DraggableName id={`${p.id}|p1`} name={p.p1} />
                          </DroppableSlot>
                        </div>
                        {p.bye ? (
                          <span className="badge badge--success">BYE 2-0</span>
                        ) : (
                          <>
                            <input
                              className="score-input"
                              type="number"
                              min={0}
                              max={2}
                              value={p.s1}
                              onChange={e => handleResult(p.id, parseInt(e.target.value, 10) || 0, p.s2)}
                            />
                            <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>vs</span>
                            <input
                              className="score-input"
                              type="number"
                              min={0}
                              max={2}
                              value={p.s2}
                              onChange={e => handleResult(p.id, p.s1, parseInt(e.target.value, 10) || 0)}
                            />
                            <div style={{ flex: 1, textAlign: 'right' }}>
                              <DroppableSlot id={`${p.id}|p2`}>
                                <DraggableName id={`${p.id}|p2`} name={p.p2} />
                              </DroppableSlot>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </DndContext>
                ) : (
                  pairings.map(p => (
                    <div key={p.id} className={`pairing-row ${p.bye ? 'is-bye' : ''}`}>
                      <span style={{ flex: 1, fontWeight: 500 }}>{p.p1}</span>
                      {p.bye ? (
                        <span className="badge badge--success">BYE 2-0</span>
                      ) : (
                        <>
                          <input
                            className="score-input"
                            type="number"
                            min={0}
                            max={2}
                            value={p.s1}
                            onChange={e => handleResult(p.id, parseInt(e.target.value, 10) || 0, p.s2)}
                          />
                          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>vs</span>
                          <input
                            className="score-input"
                            type="number"
                            min={0}
                            max={2}
                            value={p.s2}
                            onChange={e => handleResult(p.id, p.s1, parseInt(e.target.value, 10) || 0)}
                          />
                          <span style={{ flex: 1, fontWeight: 500, textAlign: 'right' }}>{p.p2}</span>
                        </>
                      )}
                    </div>
                  ))
                )
              ) : (
                pairings.map(p => (
                  <div key={p.id} className={`pairing-row ${p.bye ? 'is-bye' : ''}`}>
                    <span style={{ flex: 1, fontWeight: 500 }}>{p.p1}</span>
                    {p.bye ? (
                      <span className="badge badge--success">BYE 2-0</span>
                    ) : (
                      <>
                        <span className="tabular" style={{ fontWeight: 600 }}>
                          {p.s1} - {p.s2}
                        </span>
                        <span style={{ flex: 1, textAlign: 'right' }}>{p.p2}</span>
                      </>
                    )}
                  </div>
                ))
              )}
              {isLast && (
                <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                  <Btn
                    onClick={() => setDragEnabled(d => !d)}
                    className={dragEnabled ? 'btn--warning-active' : ''}
                  >
                    {dragEnabled ? '⠿ Drag ON — tocca per disattivare' : '⠿ Modifica pairing'}
                  </Btn>
                  <Btn success onClick={handleStartRound}>
                    Genera Round {currentRound + 1}
                  </Btn>
                  <Btn primary onClick={handleFinishWithDecks}>
                    Salva classifica / Chiudi torneo
                  </Btn>
                </div>
              )}
            </Card>
          )
        })}

      {editMode && currentRound > 0 && (
        <Card title="Classifica parziale">
          {calcStandings(entries.map(e => e.player_name), results).map((p, i) => (
            <Row key={p.name}>
              <span style={{ minWidth: 24, color: i < 2 ? 'var(--warning)' : 'var(--text-muted)', fontSize: 13, fontWeight: 600 }}>
                {i + 1}
              </span>
              <span style={{ flex: 1, fontWeight: 500 }}>{p.name}</span>
              <span className="tabular" style={{ fontSize: 13, color: 'var(--primary-accent)', fontWeight: 600 }}>
                {p.pts}pt
              </span>
              <span className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {(p.omw * 100).toFixed(0)}% OMW
              </span>
            </Row>
          ))}
        </Card>
      )}
    </div>
  )
}

function DraggableName({ id, name }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id })
  return (
    <span
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`draggable-name ${isDragging ? 'is-dragging' : ''}`}
    >
      {name} <span style={{ color: 'var(--text-subtle)', fontSize: 11 }}>⠿</span>
    </span>
  )
}

function DroppableSlot({ id, children }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <span ref={setNodeRef} className={`droppable-slot ${isOver ? 'is-over' : ''}`}>
      {children}
    </span>
  )
}
