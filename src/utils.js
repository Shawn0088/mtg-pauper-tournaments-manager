export function fmt(s) {
  const sign = s < 0 ? '-' : ''
  const abs = Math.abs(s)
  const m = String(Math.floor(abs / 60)).padStart(2, '0')
  const sc = String(abs % 60).padStart(2, '0')
  return `${sign}${m}:${sc}`
}

export function getChartThemeOptions(isDark) {
  const tickColor = isDark ? '#a1a6bd' : '#5a5a6e'
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(16, 16, 28, 0.06)'
  return {
    tickColor,
    gridColor,
    tooltipBg: isDark ? '#1c1e2e' : '#18181f',
    tooltipFg: '#f8fafc',
  }
}
