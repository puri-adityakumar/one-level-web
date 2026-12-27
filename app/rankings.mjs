// A new rules version starts its own comparison group. Site fixes leave this unchanged.
export const rulesVersion = '0.0.1'

export const checks = {
  start: 'Start without help',
  controls: 'Use the controls and camera',
  goal: 'Understand the goal',
  finish: 'Reach an ending',
  restart: 'Restart successfully',
}

export const boards = {
  rank: {
    label: 'Best game',
    description:
      'The creator compares games in pairs and picks the one they would recommend first.',
  },
  usd: {
    label: 'Most affordable',
    description: 'Lowest verified cost across the whole team, including paid tools and retries.',
  },
  seconds: {
    label: 'Fastest build',
    description:
      'Shortest time from dispatch to the last agent finishing, including interruptions.',
  },
}

export function unrankedReason(g, key) {
  if (g.rulesVersion && g.rulesVersion !== rulesVersion) return 'Different rules'
  const values = Object.keys(checks).map((k) => g.checks?.[k])
  if (values.includes(false)) return 'Failed play check'
  if (!g.rulesVersion || values.some((value) => value !== true)) return 'Playtest pending'
  if (key === 'rank' && g.rank == null) return 'Comparison pending'
  if (key === 'usd' && (g.usd == null || g.costVerified !== true)) return 'Cost unverified'
  if (key === 'seconds' && g.seconds == null) return 'Time unavailable'
  return null
}

// Rank before search and alternate sorts. Equal values share a place and consume both positions.
export function standings(games, key) {
  if (!Object.hasOwn(boards, key)) throw new Error('Unknown leaderboard')
  const rows = games.map((game) => ({ game, reason: unrankedReason(game, key), place: null }))
  const value = (row) => (row.reason ? Infinity : row.game[key])
  rows.sort((a, b) => value(a) - value(b))
  for (const [i, row] of rows.entries()) {
    if (row.reason) break
    row.place = i > 0 && value(row) === value(rows[i - 1]) ? rows[i - 1].place : i + 1
  }
  return rows
}

export function boardGames(games, compact = false) {
  // Each preview needs just its own top five, including ties at the cutoff.
  const include = new Set()
  if (compact) {
    for (const key of Object.keys(boards)) {
      for (const { game, place } of standings(games, key)) {
        if (place == null || place > 5) break
        include.add(game.id)
      }
    }
  }
  return games
    .filter((g) => !compact || include.has(g.id))
    .map(
      ({
        id,
        title,
        model,
        harness,
        harnessVersion,
        provider,
        finishedAt,
        rank,
        seconds,
        usd,
        tokens,
        agents,
        checks,
        costVerified,
        rulesVersion,
      }) => ({
        id,
        title,
        model,
        harness,
        harnessVersion,
        provider,
        finishedAt,
        rank,
        seconds,
        usd,
        tokens,
        agents,
        checks,
        costVerified,
        rulesVersion,
      }),
    )
}
