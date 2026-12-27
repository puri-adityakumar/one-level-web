import { runs } from './runs.mjs'
import { date, gamePath, ordered } from './format.mjs'
import Board from './board'
import Gallery from './gallery'
import Workflow from './workflow'

export default function Home() {
  const games = runs()
  const latest = games[0]
  return (
    <>
      <section className={'intro' + (latest?.media.length ? ' featured' : '')}>
        <div className="overview">
          <small>3D game development test</small>
          <h1>
            One Level<span>.</span>
          </h1>
          <p>
            We give each AI model the same prompt and an empty folder. It decides what to build, how
            to play it and when it’s done.
          </p>
        </div>
        {latest?.media.length > 0 && <Gallery media={latest.media} title={latest.title} />}
        <div className="latest">
          <small>Latest test</small>
          {latest ? (
            <>
              <h2>
                <a href={gamePath(latest)}>{latest.title} ↗</a>
              </h2>
              <p>
                {latest.model} &nbsp;·&nbsp;{' '}
                <time dateTime={latest.finishedAt || undefined}>
                  {date(latest.finishedAt, true)}
                </time>
              </p>
            </>
          ) : (
            <p>First game awaiting publication</p>
          )}
        </div>
      </section>
      <section className="section">
        <div className="section-head">
          <h2>How it works</h2>
          <a href="/how-it-works/">
            Full method <span>→</span>
          </a>
        </div>
        <Workflow />
      </section>
      <section className="section">
        <div className="section-head">
          <h2>Leaderboard</h2>
          <a href="/leaderboard/">
            All results <span>→</span>
          </a>
        </div>
        <Board
          hasResults={games.length > 0}
          games={ordered(games)
            .filter((g) => g.rank != null)
            .slice(0, 5)
            .map(({ id, rank, title, model, seconds, tokens, usd }) => ({
              id,
              rank,
              title,
              model,
              seconds,
              tokens,
              usd,
            }))}
        />
      </section>
    </>
  )
}
