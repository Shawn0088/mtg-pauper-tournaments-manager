import { useState, useEffect, useCallback } from 'react'

const STORAGE_KEY = 'mtg_theme'
const EVENT_NAME = 'mtg-theme-change'

function readStoredTheme() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(readStoredTheme)

  useEffect(() => {
    const sync = () => setTheme(readStoredTheme())
    window.addEventListener(EVENT_NAME, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT_NAME, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const applyTheme = useCallback(next => {
    if (next === 'dark') {
      document.documentElement.dataset.theme = 'dark'
    } else {
      delete document.documentElement.dataset.theme
    }
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Ignore storage errors
    }
    setTheme(next)
    window.dispatchEvent(new Event(EVENT_NAME))
  }, [])

  const toggleTheme = useCallback(() => {
    applyTheme(readStoredTheme() === 'dark' ? 'light' : 'dark')
  }, [applyTheme])

  return { theme, isDark: theme === 'dark', toggleTheme }
}
