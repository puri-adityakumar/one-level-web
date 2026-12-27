// Treat submissions as data. Never load a game's code, package scripts or dependencies.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const levels = [
  ['family', /^[a-z0-9]+(?:-[a-z0-9]+)*$/],
  ['version', /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/],
  ['mode', /^(solo|team)$/],
  ['run ID', /^[a-z0-9][a-z0-9-]*$/],
]

function checkName(name, depth) {
  const [label, pattern] = levels[depth]
  if (typeof name !== 'string' || !pattern.test(name)) throw new Error('Invalid ' + label + ' in game path')
}

const privateFile = /^(?:\.git|\.env.*|\.npmrc|node_modules|captures|\.next|\.vercel|.*\.(?:log|zip)|(?:receipt|billing-summary)\.json|.*\.ndjson|(?:TASK|AGENTS)\.md)$/i

function checkFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (privateFile.test(entry.name) || !(entry.isDirectory() || entry.isFile()))
      throw new Error('Unexpected submission file ' + file)
    if (entry.isDirectory()) checkFiles(file)
  }
}

export function archive(root) {
  const games = new Map()
  function visit(dir, depth) {
    if (!fs.lstatSync(dir).isDirectory()) throw new Error('Expected a plain directory ' + dir)
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (depth === 0 && entry.name === 'README.md' && entry.isFile()) continue
      checkName(entry.name, depth)
      const child = path.join(dir, entry.name)
      if (!entry.isDirectory()) throw new Error('Expected a plain directory ' + child)
      if (depth < levels.length - 1) {
        visit(child, depth + 1)
      } else {
        if (games.has(entry.name)) throw new Error('Duplicate run ID ' + entry.name)
        checkFiles(child)
        games.set(entry.name, child)
      }
    }
  }
  visit(path.join(root, 'games'), 0)
  return games
}

export function prepare(root, parts) {
  if (parts.length !== levels.length) throw new Error('Expected FAMILY VERSION solo|team RUN-ID')
  parts.forEach(checkName)
  if (archive(root).has(parts.at(-1))) throw new Error('Duplicate run ID ' + parts.at(-1))
  const dir = path.join(root, 'games', ...parts)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...parts] = process.argv.slice(2)
  if (command === 'prepare') console.log(prepare(process.cwd(), parts))
  else if (command === 'check') console.log('Game source folders checked', archive(process.cwd()).size)
  else throw new Error('Use prepare or check')
}
