import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRun } from '../app/runs.mjs'
const f = 'fixture.json'
const item = {
  model: 'fixture',
  harness: 'test',
  harnessVersion: '1.0',
  provider: 'Test provider',
  reasoning: 'max',
  reasoningTokens: null,
  title: 'Sample',
  setup: 'Research enabled',
  process: 'Delegation available and unused',
  inputTokens: null,
  outputTokens: null,
  cachedTokens: null,
  peakAgents: 1,
  stop: 'Time limit',
  playReview: 'Unplayable',
  reviewer: 'Independent',
  codeReview: 'No output',
  seconds: 2,
  tokens: null,
  agents: 0,
  usd: null,
  source: null,
  play: null,
}
test('a stopped run preserves unknowns and measured zeros', () => {
  const run = parseRun(f, item)
  assert.equal(run.agents, 0)
  assert.equal(run.tokens, null)
})
test('unexpected fields, invalid counts and unsafe links are refused', () => {
  for (const extra of [
    { prompt: 'private' },
    { agents: -1 },
    { harnessVersion: '' },
    { reasoning: '' },
    { provider: '' },
    { reasoningTokens: 7, outputTokens: 3 },
    { peakAgents: 2 },
    { cachedTokens: 100, inputTokens: 5 },
    { tokens: 0.5 },
    { play: 'javascript:void(0)' },
    { source: 'https://user:pass@example.org/' },
  ]) {
    assert.throws(() => parseRun(f, { ...item, ...extra }))
  }
  assert.equal(parseRun(f, { ...item, source: 'https://example.org/game' }).id, 'fixture')
})
