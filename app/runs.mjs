import { checks, standings } from './rankings.mjs'
import fs from 'node:fs'
import path from 'node:path'

const labels = [
  'model',
  'harness',
  'harnessVersion',
  'provider',
  'reasoning',
  'title',
  'setup',
  'process',
  'stop',
  'playReview',
  'reviewer',
  'codeReview',
]
const numbers = [
  'seconds',
  'tokens',
  'agents',
  'usd',
  'inputTokens',
  'outputTokens',
  'reasoningTokens',
  'cachedTokens',
  'peakAgents',
]
const fields = [
  ...labels,
  ...numbers,
  'source',
  'play',
  'decisions',
  'finishedAt',
  'rank',
  'media',
  'checks',
  'costVerified',
  'labVersion',
  'rulesVersion',
]
const filename = /^[a-z0-9][a-z0-9-]*\.json$/
const text = (s) => typeof s === 'string' && s.trim().length > 0

function link(s) {
  if (!text(s) || !s.startsWith('https://') || /[\s\\]/.test(s)) return false
  const url = URL.parse(s)
  return url && !url.username && !url.password && !url.search
}

export const mediaBudget = 1_500_000
export function mediaBytes(media) {
  return media.reduce((total, m) => total + m.bytes + (m.posterBytes ?? 0), 0)
}

function validateMedia(media, fail) {
  if (!Array.isArray(media) || media.length > 4) fail('media')
  const size = (n) => Number.isSafeInteger(n) && n > 0
  for (const item of media) {
    if (
      !item ||
      !['image', 'video'].includes(item.kind) ||
      !link(item.src) ||
      !text(item.alt) ||
      !size(item.bytes)
    )
      fail('media')
    const keys = ['kind', 'src', 'alt', 'bytes']
    if (item.kind === 'video') {
      keys.push('poster', 'posterBytes')
      if (!link(item.poster) || !size(item.posterBytes)) fail('poster')
    }
    if (Object.keys(item).some((k) => !keys.includes(k))) fail('media fields')
  }
  if (mediaBytes(media) > mediaBudget) fail('media budget')
}

export function parseRun(file, data) {
  const fail = (key) => {
    throw new Error('Check ' + key + ' in ' + file)
  }
  if (!filename.test(file)) fail('filename')
  if (!data || typeof data !== 'object' || Object.keys(data).some((k) => !fields.includes(k)))
    fail('fields')
  const id = file.slice(0, -5)
  for (const k of labels) if (!text(data[k])) fail(k)
  for (const k of numbers) {
    const x = data[k]
    if (x !== null && (!(k === 'usd' ? Number.isFinite(x) : Number.isSafeInteger(x)) || x < 0))
      fail(k)
  }
  if (
    data.cachedTokens !== null &&
    data.inputTokens !== null &&
    data.cachedTokens > data.inputTokens
  )
    fail('cachedTokens')
  if (
    data.peakAgents !== null &&
    (data.peakAgents === 0 || (data.agents !== null && data.peakAgents > data.agents + 1))
  )
    fail('peakAgents')
  if (
    data.reasoningTokens !== null &&
    data.outputTokens !== null &&
    data.reasoningTokens > data.outputTokens
  )
    fail('reasoningTokens')
  if (
    data.tokens !== null &&
    data.inputTokens !== null &&
    data.outputTokens !== null &&
    data.tokens !== data.inputTokens + data.outputTokens
  )
    fail('tokens')
  for (const k of ['source', 'play']) if (data[k] !== null && !link(data[k])) fail(k)
  if (
    data.decisions != null &&
    data.decisions !== '/decisions/' + id + '/DECISIONS.md' &&
    !link(data.decisions)
  )
    fail('decisions')
  if (data.rank != null && (!Number.isSafeInteger(data.rank) || data.rank < 1)) fail('rank')
  if (
    data.labVersion != null &&
    (typeof data.labVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(data.labVersion))
  )
    fail('labVersion')
  if (data.finishedAt != null) {
    const value = data.finishedAt
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')
    )
      fail('finishedAt')
  }
  if (
    data.rulesVersion !== undefined &&
    (typeof data.rulesVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(data.rulesVersion))
  )
    fail('rulesVersion')
  if (data.checks !== undefined) {
    if (
      !data.checks ||
      typeof data.checks !== 'object' ||
      Array.isArray(data.checks) ||
      Object.keys(data.checks).length !== Object.keys(checks).length ||
      Object.keys(checks).some((k) => ![true, false, null].includes(data.checks[k]))
    )
      fail('checks')
    if (!data.rulesVersion) fail('rulesVersion')
    if (data.rank != null && Object.values(data.checks).some((v) => v !== true)) fail('rank')
  } else if (data.rulesVersion) fail('checks')
  if (data.costVerified !== undefined && typeof data.costVerified !== 'boolean')
    fail('costVerified')
  if (data.costVerified && data.usd == null) fail('usd')
  const result = {
    id,
    labVersion: null,
    rulesVersion: null,
    checks: null,
    costVerified: false,
    rank: null,
    decisions: null,
    media: [],
    finishedAt: null,
    ...data,
  }
  validateMedia(result.media, fail)
  return result
}

export function readRun(file, root = process.cwd()) {
  if (!filename.test(file)) throw new Error('Invalid result filename')
  const p = path.join(root, 'results', file)
  if (!fs.lstatSync(p).isFile()) throw new Error('Expected a plain result file')
  const run = parseRun(file, JSON.parse(fs.readFileSync(p, 'utf8')))
  if (
    run.decisions?.startsWith('/') &&
    !fs.lstatSync(path.join(root, 'public', run.decisions)).isFile()
  )
    throw new Error('Expected a reviewed Markdown file')
  return run
}

export function runs(root = process.cwd()) {
  const dir = path.join(root, 'results')
  if (!fs.existsSync(dir)) return []
  const time = (g) => (g.finishedAt ? Date.parse(g.finishedAt) : -Infinity)
  const data = fs
    .readdirSync(dir)
    .map((file) => readRun(file, root))
    .sort((a, b) => time(b) - time(a) || b.id.localeCompare(a.id))
  for (const { game, place } of standings(data, 'rank')) {
    if (place !== null && game.rank !== place)
      throw new Error('Inconsistent playtest rank for ' + game.id)
  }
  return data
}
