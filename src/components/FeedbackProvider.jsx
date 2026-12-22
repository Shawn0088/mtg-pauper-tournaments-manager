import { useState, useCallback, useEffect, useRef } from 'react'
import { FeedbackContext } from '../hooks/useFeedback'

export default function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const [dialog, setDialog] = useState(null)
  const resolveRef = useRef(null)
  const timersRef = useRef(new Map())
  const nextIdRef = useRef(1)

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      timers.forEach(t => clearTimeout(t))
      timers.clear()
    }
  }, [])

  const dismissToast = useCallback(id => {
    const timer = timersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timersRef.current.delete(id)
    }
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  const showToast = useCallback(
    (message, type = 'info') => {
      const id = nextIdRef.current++
      setToasts(prev => [...prev, { id, message, type }])
      const timer = setTimeout(() => {
        timersRef.current.delete(id)
        setToasts(prev => prev.filter(t => t.id !== id))
      }, 3200)
      timersRef.current.set(id, timer)
    },
    []
  )

  const closeDialog = useCallback(result => {
    const resolver = resolveRef.current
    resolveRef.current = null
    setDialog(null)
    if (resolver) resolver(result)
  }, [])

  const confirmDialog = useCallback(options => {
    const opts = typeof options === 'string' ? { message: options } : options
    return new Promise(resolve => {
      resolveRef.current = resolve
      setDialog({
        title: opts.title || 'Conferma operazione',
        message: opts.message || '',
        confirmLabel: opts.confirmLabel || 'Conferma',
        cancelLabel: opts.cancelLabel || 'Annulla',
        danger: Boolean(opts.danger),
      })
    })
  }, [])

  useEffect(() => {
    if (!dialog) return
    const onKeyDown = e => {
      if (e.key === 'Escape') closeDialog(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialog, closeDialog])

  return (
    <FeedbackContext.Provider value={{ showToast, confirmDialog }}>
      {children}

      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map(t => (
            <div key={t.id} className={`toast toast--${t.type}`}>
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Chiudi notifica"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  opacity: 0.85,
                  cursor: 'pointer',
                  fontSize: 13,
                  padding: '0 2px',
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {dialog && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={e => {
            if (e.target === e.currentTarget) closeDialog(false)
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="mtg-confirm-title">
            <div id="mtg-confirm-title" className="modal-title">
              {dialog.title}
            </div>
            <div className="modal-message">{dialog.message}</div>
            <div className="modal-actions">
              <button type="button" className="btn btn--sm" onClick={() => closeDialog(false)}>
                {dialog.cancelLabel}
              </button>
              <button
                type="button"
                className={`btn btn--sm ${dialog.danger ? 'btn--danger' : 'btn--primary'}`}
                onClick={() => closeDialog(true)}
                autoFocus
              >
                {dialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  )
}
