import { useState } from 'react'
import { useTimer } from '../hooks/useTimer'
import { useFeedback } from '../hooks/useFeedback'
import { fmt } from '../utils'
import { Card, Btn } from './ui'

export default function TimerTab() {
  const { remaining, totalSec, running, start, pause, reset, addTime } = useTimer()
  const { showToast } = useFeedback()
  const [customMin, setCustomMin] = useState(50)

  const pct = totalSec > 0 ? Math.max(0, remaining / totalSec) * 100 : 0
  const cls =
    remaining <= 0
      ? 'var(--danger-accent)'
      : remaining < 600
        ? 'var(--warning)'
        : 'var(--primary-accent)'

  const playUrl = `${window.location.origin}${window.location.pathname}#/play`

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(playUrl)
      showToast('Link copiato negli appunti!', 'success')
    } catch {
      showToast('Impossibile copiare automaticamente il link', 'error')
    }
  }

  return (
    <div>
      <Card title="Condividi con i giocatori">
        <p className="card-desc">
          Timer e pairing in un&apos;unica pagina: i giocatori scansionano una volta e restano lì per tutta la serata.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div className="qr-box">
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(playUrl)}`}
              alt="QR Torneo live"
              width={150}
              height={150}
            />
          </div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <input
              readOnly
              className="input input--sm"
              value={playUrl}
              onClick={e => e.target.select()}
              style={{ width: '100%' }}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <Btn sm onClick={handleCopy}>
                📋 Copia link
              </Btn>
              <a href="#/stats" target="_blank" rel="noreferrer" className="btn btn--sm">
                📊 Apri statistiche pubbliche
              </a>
            </div>
          </div>
        </div>
      </Card>

      <Card title="Timer Round">
        <div style={{ textAlign: 'center' }}>
          <div
            className="tabular"
            style={{
              fontSize: 64,
              fontWeight: 600,
              letterSpacing: -2,
              color: cls,
              margin: '20px 0',
              lineHeight: 1.05,
            }}
          >
            {fmt(remaining)}
          </div>
          <div className="progress-track" style={{ height: 6, marginBottom: 24 }}>
            <div
              className="progress-fill"
              style={{
                background: cls,
                width: `${pct}%`,
                transition: 'width 1s linear',
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
            <Btn
              primary
              onClick={running ? pause : start}
              style={{ fontSize: 16, padding: '10px 24px' }}
            >
              {running ? '⏸ Pausa' : '▶ Avvia'}
            </Btn>
            <Btn onClick={() => reset()}>↺ Reset</Btn>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
            {[-5, -1, 1, 5, 10].map(m => (
              <Btn key={m} sm onClick={() => addTime(m)}>
                {m > 0 ? '+' : ''}
                {m}m
              </Btn>
            ))}
          </div>
        </div>
      </Card>

      <Card title="Durata personalizzata">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            type="number"
            min={1}
            max={180}
            value={customMin}
            onChange={e => setCustomMin(parseInt(e.target.value, 10) || 50)}
            style={{ flex: 1 }}
          />
          <span style={{ color: 'var(--text-muted)' }}>min</span>
          <Btn primary onClick={() => reset(customMin * 60)}>
            Imposta
          </Btn>
        </div>
      </Card>
    </div>
  )
}
