export const number = (n) => (n == null ? '—' : n.toLocaleString('en-US'))
export const cost = (n) =>
  n == null
    ? '—'
    : '$' +
      n.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      })
export function runCost(g) {
  return (g.usd != null && !g.costVerified ? '≈' : '') + cost(g.usd)
}
export function duration(n) {
  if (n == null) return '—'
  const hours = Math.floor(n / 3600)
  const mins = Math.floor(n / 60) % 60
  return [hours && hours + 'h', mins && mins + 'm', (n % 60 || n === 0) && (n % 60) + 's']
    .filter(Boolean)
    .join(' ')
}
export function date(iso, time = false) {
  if (!iso) return 'Date unavailable'
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(time && { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }),
  })
}
export const gamePath = (g) => '/games/' + g.id + '/'
export function ordered(games, key = 'rank', select = (item) => item) {
  const value = (g) => (key === 'finishedAt' && g.finishedAt ? -Date.parse(g.finishedAt) : g[key])
  return [...games].sort((a, b) => (value(select(a)) ?? Infinity) - (value(select(b)) ?? Infinity))
}
