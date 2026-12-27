import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hostedHTML, publish } from '../scripts/pages.mjs'
import { runs } from '../app/runs.mjs'
import { archive } from '../scripts/games.mjs'

test('package only reviewed games, their runtime files and the declared gallery media', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'one-level-pages-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const dest = path.join(tmp, 'release')
  const sources = archive(process.cwd())
  const count = publish(process.cwd(), dest)
  const builds = JSON.parse(fs.readFileSync('pages/builds.json'))
  assert.equal(count, Object.keys(builds).length)
  const library = fs.readFileSync(path.join(dest, 'index.html'), 'utf8')
  for (const game of runs().filter(g => Object.hasOwn(builds, g.id))) {
    const route = 'play/' + game.id + '/'
    assert.ok(library.includes('href="' + route + '"'))
    const folder = path.join(dest, route)
    const files = fs.readdirSync(folder, { recursive: true }).filter(f => fs.statSync(path.join(folder, f)).isFile())
    assert.deepEqual(files.sort(), builds[game.id].files.sort())
    assert.ok(files.every(f => !/^(?:test|serve|README|DECISIONS|captures|node_modules|package)/i.test(f)))
    const html = fs.readFileSync(path.join(folder, 'index.html'), 'utf8')
    assert.match(html, /Content-Security-Policy/)
    if (game.id === 'ebb') {
      const raw = fs.readFileSync(path.join(sources.get(game.id), 'index.html'), 'utf8')
      assert.ok(!raw.includes('me.show(null),a.show(!0)'))
      assert.ok(html.includes('me.show(null),a.show(!0)'))
      assert.throws(() => hostedHTML('ebb', html), /Review EBB/)
    }
  }
})
