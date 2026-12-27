// Inspect source as data. Never run a submission's scripts or install its packages.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const model = /^(?:[a-z][a-z0-9]*-)+[a-z]*\d+(?:\.\d+)*(?:-[a-z0-9]+)*$/
const runId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const privateFile = /^(?:\.git|\.env.*|\.npmrc|node_modules|captures|\.next|\.vercel|.*\.(?:log|zip)|(?:receipt|billing-summary)\.json|.*\.ndjson|(?:TASK|AGENTS)\.md)$/i

// The lead comes first. Each distinct helper model appears once.
function validate(lineup, id) {
  const names = lineup.split('+')
  if (names.some((name) => !model.test(name)) || new Set(names).size !== names.length)
    throw new Error('Expected distinct model names with versions, e.g. astra-6.3+sol-6.2')
  if (!runId.test(id)) throw new Error('Invalid run ID')
}

function checkFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (privateFile.test(entry.name) || !(entry.isDirectory() || entry.isFile()))
      throw new Error('Unexpected submission file ' + file)
    if (entry.isDirectory()) checkFiles(file)
  }
}

export function archive(root) {
  const dir = path.join(root, 'games')
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('Expected a plain directory ' + dir)
  const games = new Map()
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'README.md' && entry.isFile()) continue
    if (!entry.isDirectory()) throw new Error('Expected a plain directory ' + entry.name)
    const parts = entry.name.split('--')
    if (parts.length !== 2) throw new Error('Expected games/MODELS--RUN-ID')
    const [lineup, id] = parts
    validate(lineup, id)
    if (games.has(id)) throw new Error('Duplicate run ID ' + id)
    const child = path.join(dir, entry.name)
    checkFiles(child)
    games.set(id, child)
  }
  return games
}

export function prepare(root, parts) {
  if (parts.length !== 2) throw new Error('Expected MODEL-VERSION[+HELPER-VERSION] RUN-ID')
  const [lineup, id] = parts
  validate(lineup, id)
  if (archive(root).has(id)) throw new Error('Duplicate run ID ' + id)
  const dir = path.join(root, 'games', lineup + '--' + id)
  fs.mkdirSync(dir)
  return dir
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...parts] = process.argv.slice(2)
  if (command === 'prepare') console.log(prepare(process.cwd(), parts))
  else if (command === 'check') console.log('Game source folders checked', archive(process.cwd()).size)
  else throw new Error('Use prepare or check')
}
