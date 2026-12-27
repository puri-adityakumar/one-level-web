import { notFound } from 'next/navigation'
import { readRun, runs } from '../../runs.mjs'
import { checks, unrankedReason } from '../../rankings.mjs'
import { runCost, date, duration, number } from '../../format.mjs'
import Gallery from '../../gallery'
import Shelf from '../../shelf'
import builds from '../../../pages/builds.json'

export const dynamicParams = false
export function generateStaticParams() {
  return [{ id: [] }, ...runs().map(({ id }) => ({ id: [id] }))]
}
async function game(params) {
  const { id } = await params
  if (!id?.length) return null
  if (id.length !== 1 || !/^[a-z0-9][a-z0-9-]*$/.test(id[0])) notFound()
  try {
    return readRun(id[0] + '.json')
  } catch (e) {
    if (e.code === 'ENOENT') notFound()
    throw e
  }
}
export async function generateMetadata({ params }) {
  const g = await game(params)
  return { title: g ? g.title + ' by ' + g.model : 'All games' }
}

export default async function Game({ params }) {
  const g = await game(params)
  if (!g) {
    const games = runs()
    return (
      <>
        <div className="page-head">
          <small>Latest first</small>
          <h1>All games</h1>
          <p>Play in a desktop browser with WebGL 2 and a keyboard. Each test includes the source, design notes and recorded results.</p>
          <div className="links"><a href="/leaderboard/">Compare results →</a></div>
        </div>
        <Shelf games={games} />
        {!games.length && <p>No games have been published yet.</p>}
      </>
    )
  }
  const build = builds[g.id]
  const stats = [
    ['Playtest rank', unrankedReason(g, 'rank') || '#' + g.rank],
    ['Elapsed', duration(g.seconds)],
    ['Tokens', number(g.tokens)],
    ['Cost', runCost(g)],
    ['Subagents', number(g.agents)],
    ['Peak agents', number(g.peakAgents)],
    ['Input', number(g.inputTokens)],
    ['Cached input', number(g.cachedTokens)],
    ['Output', number(g.outputTokens)],
    ['Reasoning', number(g.reasoningTokens)],
  ]
  return (
    <article>
      <div className="page-head">
        <a className="back" href="/games/">
          ← All games
        </a>
        <h1>{g.title}</h1>
        <p>
          {g.model} · <time dateTime={g.finishedAt || undefined}>{date(g.finishedAt, true)}</time>
          {g.labVersion && <> · <a href="/how-it-works/#versions">Tested with Lab v{g.labVersion}</a></>}
        </p>
        <div className="links">
          {g.play && (
            <a className="play" href={g.play}>
              Play game ↗
            </a>
          )}
          {g.source && <a href={g.source}>Source ↗</a>}
          {g.decisions && <a href={g.decisions}>DECISIONS.md ↗</a>}
        </div>
        {build && <p className="game-controls">{build.controls}</p>}
        {build?.note && <p className="game-controls">{build.note}</p>}
      </div>
      <Gallery media={g.media} title={g.title} />
      <section className="section">
        <h2>The run</h2>
        <dl className="stats">
          {stats.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="note">
          Input includes cache hits. Output includes reported reasoning. Missing measurements appear
          as a dash. {g.usd != null && !g.costVerified && 'The cost is an estimate.'}
        </p>
        <div className="pair">
          <section>
            <h3>
              {g.harness} {g.harnessVersion}
            </h3>
            <p>
              {g.provider} · {g.reasoning} reasoning
            </p>
            <p>{g.setup}</p>
          </section>
          <section>
            <h3>How the team worked</h3>
            <p>{g.process}</p>
            <p>{g.stop}</p>
          </section>
        </div>
      </section>
      <section className="section">
        <div className="section-head">
          <h2>Play checks</h2>
          <a href="/how-it-works/#reviews">
            How we judge →
          </a>
        </div>
        <ul className="checklist">
          {Object.entries(checks).map(([key, label]) => {
            const value = g.checks?.[key]
            return (
              <li key={key}>
                {label}{' '}
                <strong data-result={String(value)}>
                  {value == null ? 'Pending' : value ? 'Pass' : 'Fail'}
                </strong>
              </li>
            )
          })}
        </ul>
      </section>
      <section className="section pair">
        <section>
          <small>Human playtest</small>
          <h2>Play notes</h2>
          <p>{g.playReview}</p>
        </section>
        <section>
          <small>{g.reviewer}</small>
          <h2>{g.reviewer === 'Independent review pending' ? 'Build checks' : 'Code review'}</h2>
          <p>{g.codeReview}</p>
        </section>
      </section>
    </article>
  )
}
