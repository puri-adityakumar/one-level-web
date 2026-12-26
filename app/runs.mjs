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
const fields = [...labels, ...numbers, 'source', 'play']

function link(s) {
  if (typeof s !== 'string') return false
  const url = URL.parse(s)
  return url?.protocol === 'https:' && !url.username && !url.password
}

export function parseRun(file, data) {
  const fail = (key) => {
    throw new Error('Check ' + key + ' in ' + file)
  }
  if (!/^[a-z0-9][a-z0-9-]*\.json$/.test(file)) fail('filename')
  if (!data || typeof data !== 'object' || Object.keys(data).some((k) => !fields.includes(k)))
    fail('fields')
  for (const k of labels) if (typeof data[k] !== 'string' || !data[k].trim()) fail(k)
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
  if (data.source !== null && !link(data.source)) fail('source')
  if (data.play !== null && !link(data.play)) fail('play')
  return { id: file.slice(0, -5), ...data }
}

export function runs() {
  const dir = path.join(process.cwd(), 'results')
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .sort()
    .reverse()
    .map((file) => {
      const p = path.join(dir, file)
      if (!fs.lstatSync(p).isFile()) throw new Error('Expected a plain result file')
      return parseRun(file, JSON.parse(fs.readFileSync(p, 'utf8')))
    })
}
