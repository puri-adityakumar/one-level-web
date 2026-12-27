'use client'
import { useState } from 'react'
import { cost, date, duration, gamePath, number, ordered } from './format.mjs'

export default function Board({ games, full = false, hasResults = games.length > 0 }) {
  const [sort, setSort] = useState('rank')
  const [query, setQuery] = useState('')
  const matches = games.filter((game) =>
    [game.model, game.title, game.harness, game.provider]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const visible = ordered(matches, sort)
  return (
    <>
      {full && games.length > 0 && (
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
              <option value="rank">Playtest rank</option>
              <option value="finishedAt">Most recent</option>
              <option value="seconds">Shortest run</option>
              <option value="usd">Lowest cost</option>
              <option value="tokens">Fewest tokens</option>
            </select>
          </label>
        </div>
      )}
      <div className="scroll" role="region" tabIndex={0} aria-label="Game rankings">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Game</th>
              <th>Model</th>
              {full && (
                <>
                  <th>Finished</th>
                  <th>Harness</th>
                </>
              )}
              <th>Time</th>
              <th>Tokens</th>
              {full && <th>Helpers</th>}
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((g) => (
              <tr key={g.id}>
                <td>{g.rank == null ? '—' : '#' + g.rank}</td>
                <th scope="row">
                  <a href={gamePath(g)}>{g.title}</a>
                </th>
                <td>{g.model}</td>
                {full && (
                  <>
                    <td>{date(g.finishedAt)}</td>
                    <td>
                      {g.harness} {g.harnessVersion}
                    </td>
                  </>
                )}
                <td>{duration(g.seconds)}</td>
                <td>{number(g.tokens)}</td>
                {full && <td>{number(g.agents)}</td>}
                <td>{cost(g.usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && (
        <p className="empty" role="status">
          {!hasResults
            ? 'The first playtest will open the leaderboard.'
            : full
              ? 'No games match your search.'
              : 'Published games are waiting for a playtest rank.'}
        </p>
      )}
    </>
  )
}
