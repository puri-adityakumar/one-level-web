import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { parseRun, runs } from '../app/runs.mjs'
import { boardGames, checks, rulesVersion, standings } from '../app/rankings.mjs'
import { runCost } from '../app/format.mjs'

const template = JSON.parse(fs.readFileSync('run.template.json'))
const pass = Object.fromEntries(Object.keys(checks).map((k) => [k, true]))
function game(id, fields = {}) {
  const labels = Object.fromEntries(
    Object.entries(template).map(([k, v]) => [k, v === '' ? 'sample' : v]),
  )
  return parseRun(id + '.json', {
    ...labels,
    checks: pass,
    rank: 1,
    seconds: 100,
    usd: 5,
    costVerified: true,
    ...fields,
  })
}
const places = (games, key) => standings(games, key).map(({ game, place }) => [game.id, place])
test('separate winners, shared places and equal times', () => {
  const games = [game('a'), game('b', { rank: 2, usd: 1 }), game('c', { rank: 2, seconds: 35 })]
  assert.deepEqual(places(games, 'rank'), [
    ['a', 1],
    ['b', 2],
    ['c', 2],
  ])
  assert.deepEqual(places(games, 'usd'), [
    ['b', 1],
    ['a', 2],
    ['c', 2],
  ])
  assert.deepEqual(places(games, 'seconds'), [
    ['c', 1],
    ['a', 2],
    ['b', 2],
  ])
  assert.deepEqual(places([game('a'), game('b'), game('c', { rank: 3 })], 'rank'), [
    ['a', 1],
    ['b', 1],
    ['c', 3],
  ])
  assert.equal(games[0].rank, 1)
})
test('all five checks must pass, and the same rules apply to every board', () => {
  assert.equal(Object.keys(checks).length, 5)
  assert.equal(template.rulesVersion, rulesVersion)
  for (const key of Object.keys(checks))
    for (const v of [false, null]) {
      const g = game('a', { checks: { ...pass, [key]: v }, rank: null, usd: 0, seconds: 1 })
      for (const board of ['usd', 'seconds', 'rank'])
        assert.equal(standings([g], board)[0].place, null)
    }
  const other = game('older', { rulesVersion: '0.0.0' })
  const legacy = game('legacy', { rulesVersion: undefined, checks: undefined })
  for (const board of ['usd', 'seconds', 'rank'])
    assert.deepEqual(places([other, legacy], board), [
      ['older', null],
      ['legacy', null],
    ])
})
test('unknown, estimated or zero measurements are distinct', () => {
  const games = [
    game('estimate', { costVerified: false }),
    game('no-time', { seconds: null, usd: 0, rank: null }),
    game('missing', { usd: null, costVerified: false, seconds: 0, rank: 2 }),
  ]
  assert.deepEqual(places(games, 'usd'), [
    ['no-time', 1],
    ['estimate', null],
    ['missing', null],
  ])
  assert.deepEqual(places(games, 'seconds'), [
    ['missing', 1],
    ['estimate', 2],
    ['no-time', null],
  ])
  assert.deepEqual(places(games, 'rank'), [
    ['estimate', 1],
    ['missing', 2],
    ['no-time', null],
  ])
  assert.deepEqual(games.map(runCost), ['≈$5.00', '$0.00', '—'])
})
test('refuses incomplete or contradictory new records', () => {
  for (const fields of [
    { checks: { start: true } },
    { checks: { ...pass, finish: 1 } },
    { checks: { ...pass, notes: true } },
    { checks: { ...pass, controls: false } },
    { rulesVersion: 'today' },
    { costVerified: 'yes' },
    { usd: null },
  ])
    assert.throws(() => game('bad', fields))
})
test('all three previews include every tie at fifth, without review text', () => {
  const games = Array.from({ length: 15 }, (_, i) =>
    game('g' + i, { rank: i + 1, seconds: i === 5 ? 4 : i, usd: 15 - i }),
  )
  const reduced = boardGames(games, true)
  assert.equal(reduced.length, 11)
  assert.equal('codeReview' in reduced[0], false)
  for (const k of ['rank', 'usd', 'seconds']) {
    const top = (a) => places(a, k).filter(([, v]) => v <= 5 && v !== null)
    assert.deepEqual(top(reduced), top(games))
  }
})
test('archive refuses gaps and overlapping placement after ties', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rank-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'results'))
  const write = (key, rank) => {
    const { id, ...item } = game(key, { rank })
    fs.writeFileSync(path.join(root, 'results', id + '.json'), JSON.stringify(item))
  }
  write('a', 1)
  write('b', 1)
  write('c', 2)
  assert.throws(() => runs(root), /Inconsistent/)
  write('c', 3)
  assert.equal(runs(root).length, 3)
})
