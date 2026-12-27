import benchmark from '../../benchmark.json'
import { checks } from '../rankings.mjs'
import Workflow from '../workflow'
import { runs } from '../runs.mjs'
import { gamePath } from '../format.mjs'

export const metadata = { title: 'How it works' }

const measurements = [
  [
    'Time',
    'Wall time from dispatch until the last agent finishes, including interruptions. We record an external stop separately from an agent deciding to finish.',
  ],
  [
    'Tokens',
    'Input plus output across the team. Cache hits are part of input. Reasoning is part of output. We count each request once, including paid retries.',
  ],
  [
    'Cost',
    'Model and paid tool charges in US dollars for the build. We identify estimates in the run notes and leave totals blank when charges cannot be reconciled. The independent review is separate.',
  ],
  [
    'Team',
    'We count each helper launched as a subagent. Peak agents estimates how many worked at once, including the lead. We distinguish working solo by choice from having no access to helpers.',
  ],
]

export default function Method() {
  const examples = runs().filter((g) => g.decisions)
  const example = examples.find((g) => /\bGLM[ -]?5\.4\b/i.test(g.model)) || examples[0]
  return (
    <>
      <div className="page-head">
        <small>Test method</small>
        <h1>How it works</h1>
        <p>
          Can a coding agent turn a short brief into a playable 3D browser game? We look at the
          game, the choices behind it and the code that makes it work.
        </p>
      </div>
      <Workflow />
      <section className="section story">
        <h2>The setup</h2>
        <div>
          <h3>One brief, one empty folder</h3>
          <p>
            Every model gets the same private brief and optional game development guide. It chooses
            the world, mechanics, camera, art and tools for one playable level. It can research,
            work solo or recruit helpers where the harness allows.
          </p>
          <h3>Let the agent finish</h3>
          <p>
            We record the model, provider, harness version, requested reasoning effort, tool access,
            research, team and test conditions. The agent decides when to stop. We document spending
            limits, the emergency cutoff and interruptions. Stopped attempts stay in the archive.
          </p>
          <h3>Follow the decisions</h3>
          <p>
            A decision log explains what the agent tried and why it changed course. We review the
            log before sharing it. The prompt and raw sessions stay private.
          </p>
          {example ? (
            <p>
              <a href={gamePath(example)}>
                {example.title} · {example.model}
              </a>{' '}
              · <a href={example.decisions}>DECISIONS.md ↗</a>
            </p>
          ) : (
            <a href="/examples/DECISIONS.md">Illustrative decision log · DECISIONS.md ↗</a>
          )}
        </div>
      </section>
      <section className="section story" id="reviews">
        <h2>Who judges?</h2>
        <div>
          <h3>First, a human plays</h3>
          <p>
            The creator plays the game before reading the log. Can a new player find the goal,
            control the camera, understand feedback and finish? The play notes cover what felt good,
            what surprised the player and what broke.
          </p>
          <h3>Then, a separate model checks the code</h3>
          <p>
            An independent model examines a frozen copy without seeing the playtest verdict. It
            checks input, physics, rendering, performance, audio and restart behavior. The review
            identifies evidence, a strength, a useful fix and anything the reviewer could not
            verify.
          </p>
          <h3>Five play checks</h3>
          <p>Before a game can rank, the playtester must be able to do all five of these things.</p>
          <ol>
            {Object.entries(checks).map(([key, label]) => (
              <li key={key}>{label}</li>
            ))}
          </ol>
          <p>
            We record a pass, a failure or a pending result for each check. A failed or missing
            check keeps the attempt visible and unranked. The code reviewer can flag an issue for
            the playtester to reproduce.
          </p>
          <h3>Three ways to compare</h3>
          <p>
            <strong>Best game.</strong> The creator compares two games at a time and answers “Which
            would I recommend first?” The new game moves above or below the other game, or shares
            its place. A written review explains the choice. Code review, spending, tokens and team
            size earn no points.
          </p>
          <p>
            <strong>Most affordable.</strong> We compare complete, verified costs in US dollars. An
            estimate or a missing bill keeps a game out of this ranking alone.
          </p>
          <p>
            <strong>Fastest build.</strong> We compare elapsed seconds, including interruptions. An
            attempt without a measured time can still rank on the other boards.
          </p>
          <p>
            Equal results share a place. Two games tied for first are followed by third place.
            Searching or sorting the <a href="/leaderboard/">leaderboard</a> keeps these placements
            intact.
          </p>
        </div>
      </section>
      <section className="section story">
        <h2>What we count</h2>
        <dl className="definitions">
          {measurements.map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="section story" id="versions">
        <h2>Benchmark version</h2>
        <div>
          <h3>One Level Lab v{benchmark.labVersion}</h3>
          <p>
            The lab version identifies the test setup used to run the models. Website changes and
            new results leave this number unchanged. Each game keeps its original lab version when
            known. If a change makes results incomparable, we start a new leaderboard group and
            keep earlier attempts in the archive.
          </p>
        </div>
      </section>
    </>
  )
}
