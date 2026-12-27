import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readRun, parseRun, runs, mediaBudget, mediaBytes } from '../app/runs.mjs'
import { duration, ordered, date } from '../app/format.mjs'

import { test } from 'node:test'
import assert from 'node:assert/strict'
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
test('lab version comes from the run, independent of today’s benchmark and review rules', () => {
  const meta = JSON.parse(fs.readFileSync('benchmark.json'))
  assert.deepEqual(Object.keys(meta), ['labVersion'])
  assert.match(meta.labVersion, /^\d+\.\d+\.\d+$/)
  assert.equal(parseRun(f, item).labVersion, null)
  assert.equal(parseRun(f, { ...item, labVersion: '0.0.0' }).labVersion, '0.0.0')
  for (const labVersion of ['v1.0.0', '0.1', 1, 'latest']) {
    assert.throws(() => parseRun(f, { ...item, labVersion }), /labVersion/)
  }
})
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

const image = {
  kind: 'image',
  src: 'https://assets.example.org/first.webp',
  bytes: 100000,
  alt: 'Start',
}
const clip = {
  kind: 'video',
  src: 'https://assets.example.org/clip.webm',
  bytes: 1250000,
  poster: 'https://assets.example.org/poster.webp',
  posterBytes: 150000,
  alt: 'First jump',
}

test('the gallery budgets images, videos and their posters together', () => {
  assert.equal(mediaBytes(parseRun(f, { ...item, media: [image, clip] }).media), mediaBudget)
  for (const media of [
    null,
    [null],
    [clip, clip],
    Array(5).fill(image),
    [{ ...image, alt: '' }],
    [{ ...image, src: '/local/file' }],
    [{ ...image, bytes: -1 }],
    [{ ...clip, poster: '' }],
    [{ ...clip, posterBytes: null }],
    [{ ...image, debug: 'private' }],
  ]) {
    assert.throws(() => parseRun(f, { ...item, media }))
  }
})

test('rejects invalid ranks, completion dates, totals and private links', () => {
  for (const changes of [
    { rank: 0 },
    { rank: 1.5 },
    { finishedAt: '2025-02-29T10:00:00Z' },
    { finishedAt: 'yesterday' },
    { inputTokens: 2, outputTokens: 1, tokens: 5 },
    { decisions: '/decisions/another/DECISIONS.md' },
    { decisions: 'https://host.org/log?token=private' },
  ]) {
    assert.throws(() => parseRun(f, { ...item, ...changes }))
  }
  assert.equal(parseRun(f, item).rank, null)
  assert.equal(duration(3601), '1h 1s')
  assert.equal(duration(0), '0s')
  assert.equal(duration(null), '—')
  assert.match(date('2026-01-01T00:00:00Z', true), /2026.*00:00 UTC/)
})

test('newest first is independent of filenames and playtest rank', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'one-level-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  assert.deepEqual(runs(root), [])
  fs.mkdirSync(path.join(root, 'results'))
  const put = (id, fields) =>
    fs.writeFileSync(
      path.join(root, 'results', id + '.json'),
      JSON.stringify({ ...item, ...fields }),
    )
  put('z', { rank: 1, finishedAt: '2026-01-02T00:00:00Z' })
  put('a', { rank: 2, finishedAt: '2026-11-02T00:00:00.200Z', usd: 0 })
  put('b', { usd: 1 })
  assert.throws(() => readRun('../anything.json', root), /filename/)
  assert.equal(readRun('z.json', root).rank, 1)
  const data = runs(root)
  assert.deepEqual(
    data.map((g) => g.id),
    ['a', 'z', 'b'],
  )
  assert.deepEqual(
    ordered(data).map((g) => g.id),
    ['z', 'a', 'b'],
  )
  assert.deepEqual(
    ordered(data, 'usd').map((g) => g.id),
    ['a', 'b', 'z'],
  )
  put('b', { decisions: '/decisions/b/DECISIONS.md' })
  assert.throws(() => runs(root))
  fs.mkdirSync(path.join(root, 'public/decisions/b'), { recursive: true })
  fs.writeFileSync(path.join(root, 'public/decisions/b/DECISIONS.md'), '# Reviewed')
  assert.equal(runs(root)[2].decisions, '/decisions/b/DECISIONS.md')
})
