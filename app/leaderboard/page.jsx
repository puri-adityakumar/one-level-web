import Board from '../board'
import { runs } from '../runs.mjs'

export const metadata = { title: 'Leaderboard' }

export default function Leaderboard() {
  const games = runs().map(
    ({
      id,
      rank,
      title,
      model,
      seconds,
      tokens,
      usd,
      finishedAt,
      harness,
      harnessVersion,
      provider,
      agents,
    }) => ({
      id,
      rank,
      title,
      model,
      seconds,
      tokens,
      usd,
      finishedAt,
      harness,
      harnessVersion,
      provider,
      agents,
    }),
  )
  return (
    <>
      <div className="page-head">
        <small>
          <a href="/games/">All games</a> · {games.length} {games.length === 1 ? 'test' : 'tests'}
        </small>
        <h1>Leaderboard</h1>
        <p>
          Each row is one attempt. The creator ranks games after playing them. Unranked attempts
          stay visible. <a href="/how-it-works/#reviews">How we judge</a>
        </p>
      </div>
      <Board games={games} full />
      {games.length > 0 && (
        <p className="note">
          Times are elapsed wall time. A dash means a rank or measurement is unavailable.
        </p>
      )}
    </>
  )
}
