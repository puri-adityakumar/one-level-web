'use client'
import { useState } from 'react'
import { date, duration, gamePath, number, ordered, runCost } from './format.mjs'
import { boards, standings } from './rankings.mjs'

export default function Board({ games, full = false, hasResults = games.length > 0 }) {
  const [key, setKey] = useState('rank')
  const [sort, setSort] = useState('place')
  const [query, setQuery] = useState('')
  const ranked = standings(games, key)
  const pending = !full && hasResults && !ranked.some(row => row.place !== null)
  const matched = ranked.filter(
    ({ game, place }) =>
      (full || pending || (place !== null && place <= 5)) &&
      [game.model, game.title, game.harness, game.provider]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const visible = sort === 'place' ? matched : ordered(matched, sort, (row) => row.game)
  return (
    <>
      <div role="group" aria-label="Leaderboard" className="board-switch">
        {Object.entries(boards).map(([value, { label }]) => (
          <button
            key={value}
            aria-pressed={key === value}
            onClick={() => {
              setKey(value)
              setSort('place')
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="criterion" aria-live="polite">
        {boards[key].description}
        {pending && ' Recent attempts are shown without placements until they qualify.'}
      </p>
      {full && hasResults && (
        <div className="filters">
          <input
            type="search"
            placeholder="Find a game or model"
            aria-label="Search games and models"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label>
            Sort by{' '}
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="place">Rank</option>
              <option value="finishedAt">Most recent</option>
              <option value="seconds">Shortest run</option>
              <option value="usd">Lowest cost</option>
              <option value="tokens">Fewest tokens</option>
              <option value="agents">Fewest helpers</option>
            </select>
          </label>
        </div>
      )}
      {!!visible.length && (
        <div className="scroll rank-table" role="region" tabIndex={0} aria-label="Game rankings">
          <table aria-label={boards[key].label}>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Game</th>
                <th>Model</th>
                <th className={key === 'seconds' ? 'selected-stat' : ''}>Time</th>
                <th className={key === 'usd' ? 'selected-stat' : ''}>Cost</th>
                <th>Tokens</th>
                {full && (
                  <>
                    <th>Helpers</th>
                    <th>Finished</th>
                    <th>Harness</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {visible.map(({ game: g, place, reason }) => (
                <tr key={g.id}>
                  <td>{place == null ? '—' : '#' + place}</td>
                  <th scope="row">
                    <a href={gamePath(g)}>{g.title}</a>
                    {reason && <span className="reason">{reason}</span>}
                  </th>
                  <td>{g.model}</td>
                  <td className={key === 'seconds' ? 'selected-stat' : ''}>
                    {duration(g.seconds)}
                  </td>
                  <td className={key === 'usd' ? 'selected-stat' : ''}>{runCost(g)}</td>
                  <td>
                    {number(g.tokens)}
                    <span className="mobile-unit"> tokens</span>
                  </td>
                  {full && (
                    <>
                      <td>
                        {number(g.agents)}
                        <span className="mobile-unit">
                          {' '}
                          {g.agents === 1 ? 'helper' : 'helpers'}
                        </span>
                      </td>
                      <td>{date(g.finishedAt)}</td>
                      <td>
                        {g.harness} {g.harnessVersion}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!visible.length && (
        <p className="empty" role="status">
          {!hasResults
            ? 'No games have been published yet.'
            : full
              ? 'No games match your search.'
              : 'No games qualify for this leaderboard yet.'}
        </p>
      )}
    </>
  )
}
