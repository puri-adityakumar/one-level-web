import { boardGames } from '../rankings.mjs'
import Board from '../board'
import { runs } from '../runs.mjs'

export const metadata = { title: 'Leaderboard' }

export default function Leaderboard() {
  const games = boardGames(runs())
  return (
    <>
      <div className="page-head">
        <small>
          <a href="/games/">All games</a> · {games.length} {games.length === 1 ? 'test' : 'tests'}
        </small>
        <h1>Leaderboard</h1>
        <p>
          Each row is one attempt. A game needs to pass all five play checks to compete. Every
          attempt stays visible. <a href="/how-it-works/#reviews">How we judge</a>
        </p>
      </div>
      <Board games={games} full />
      {games.length > 0 && (
        <p className="note">
          Ties share a place. A dash means a missing measurement or an unranked result. Estimated
          costs are marked with ≈.
        </p>
      )}
    </>
  )
}
