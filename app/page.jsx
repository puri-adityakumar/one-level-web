import { runs } from './runs.mjs'
import Steps from './steps.jsx'

const num = (n) => (n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 4 }))
function Game({ run: g }) {
  return (
    <article id={'run-' + g.id}>
      <header>
        <h3>{g.title}</h3>
        <span>
          {g.model} · {g.harness} {g.harnessVersion}
        </span>
      </header>
      <p>{g.provider} · Requested reasoning effort {g.reasoning}</p>
      <p>{g.setup}</p>
      <dl>
        {[
          ['Seconds', num(g.seconds)],
          ['Tokens', num(g.tokens)],
          ['Subagents', num(g.agents)],
          ['USD', num(g.usd)],
          ['Finish', g.stop],
        ].map(([key, val]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{val}</dd>
          </div>
        ))}
      </dl>
      <h4>How it worked</h4>
      <p>{g.process}</p>
      <details>
        <summary>Usage details</summary>
        <dl>
          {[
            ['Input tokens', g.inputTokens],
            ['Output tokens', g.outputTokens],
            ['Reasoning tokens', g.reasoningTokens],
            ['Cached input', g.cachedTokens],
            ['Peak active agents', g.peakAgents],
          ].map(([key, val]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{num(val)}</dd>
            </div>
          ))}
        </dl>
        <p>An em dash means the data was unavailable. Input includes cached tokens. Output includes reasoning tokens.</p>
      </details>
      <h4>Play notes</h4>
      <p>{g.playReview}</p>
      <h4>Code review by {g.reviewer}</h4>
      <p>{g.codeReview}</p>
      <div className="links">
        {g.play && <a href={g.play}>Play the game ↗</a>}
        {g.source && <a href={g.source}>Game source ↗</a>}
      </div>
    </article>
  )
}

export default function Home() {
  const data = runs()
  return (
    <main>
      <header className="mast">
        <a className="brand" href="#top" aria-label="One Level, back to top">
          <i /> One Level
        </a>
        <nav>
          <a href="#games">Games ({data.length})</a>
          <a href="#how">How it works</a>
        </nav>
      </header>
      <section id="top" className="intro">
        <div>
          <small>3D game development test</small>
          <h1>One Level</h1>
          <p>
            We give each AI model the same prompt and an empty game folder. It decides what kind of
            game to make, how to build it and when it’s done.
          </p>
        </div>
        <Steps />
      </section>
      <section id="games">
        <h2>
          Games <sup>{String(data.length).padStart(2, '0')}</sup>
        </h2>
        {data.length ? (
          data.map((g) => <Game key={g.id} run={g} />)
        ) : (
          <p className="empty">
            No published games yet. Each run will include play notes, a code review and a record of
            how the agent worked.
          </p>
        )}
      </section>
      <section id="how">
        <h2>How it works</h2>
        <div className="cols">
          <div>
            <small>01 / The brief</small>
            <p>
              Build one playable 3D level. The exact prompt stays private. Every model gets the same
              optional field guide and can do its own research.
            </p>
          </div>
          <div>
            <small>02 / The run</small>
            <p>
              The agent can work solo or form a team. We record the harness, reasoning setting, time, tokens, cost, helpers and
              any limits that stopped the run.
            </p>
          </div>
          <div>
            <small>03 / The review</small>
            <p>
              We play the game. A separate model reviews the finished code. We share both
              perspectives alongside the game’s source.
            </p>
          </div>
        </div>
      </section>
    </main>
  )
}
