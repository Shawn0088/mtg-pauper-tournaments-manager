import { useTheme } from '../hooks/useTheme'

export function Card({ title, extra, children, className = '' }) {
  return (
    <div className={`card ${className}`.trim()}>
      {(title || extra) && (
        <div className="card-header">
          {title && <div className="card-title">{title}</div>}
          {extra}
        </div>
      )}
      {children}
    </div>
  )
}

export function Row({ children, className = '' }) {
  return <div className={`row-item ${className}`.trim()}>{children}</div>
}

export function Btn({
  children,
  onClick,
  primary,
  danger,
  success,
  sm,
  disabled,
  type = 'button',
  style,
  className = '',
  title,
}) {
  const variant = primary
    ? 'btn--primary'
    : danger
      ? 'btn--danger'
      : success
        ? 'btn--success'
        : ''
  const size = sm ? 'btn--sm' : ''
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`btn ${variant} ${size} ${className}`.trim()}
      style={style}
    >
      {children}
    </button>
  )
}

export function Empty({ text = 'Nessun dato ancora.' }) {
  return <div className="empty-state">{text}</div>
}

export function ThemeToggle({ className = '', onDark = false }) {
  const { isDark, toggleTheme } = useTheme()
  const label = isDark ? 'Passa al tema chiaro' : 'Passa al tema scuro'
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`btn btn--icon ${className}`.trim()}
      style={
        onDark
          ? {
              background: 'var(--header-surface)',
              borderColor: 'var(--header-border)',
              color: 'var(--header-text)',
            }
          : undefined
      }
    >
      {isDark ? '☀️' : '🌙'}
    </button>
  )
}

export function SuggestionLists({
  players = [],
  decks = [],
  playerListId = 'mtg-player-list',
  deckListId = 'mtg-deck-list',
}) {
  return (
    <>
      {players.length > 0 && (
        <datalist id={playerListId}>
          {players.map(name => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
      {decks.length > 0 && (
        <datalist id={deckListId}>
          {decks.map(deck => (
            <option key={deck} value={deck} />
          ))}
        </datalist>
      )}
    </>
  )
}

export function PageLoader({ text = 'Caricamento...' }) {
  return (
    <div className="page-loader">
      <div className="spinner" aria-hidden="true" />
      <span>{text}</span>
    </div>
  )
}
