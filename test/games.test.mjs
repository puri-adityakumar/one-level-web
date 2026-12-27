import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { archive, prepare } from '../scripts/games.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'game-source-'))
  fs.mkdirSync(path.join(root, 'games'))
  fs.writeFileSync(path.join(root, 'games/README.md'), 'Approved sources')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('separate versions, teams and repeated runs without installing game packages', (t) => {
  const root = fixture(t)
  for (const [version, mode, id] of [
    ['6', 'solo', 'first'],
    ['6.3', 'solo', 'second'],
    ['6.3', 'team', 'third'],
    ['6.3', 'team', 'fourth'],
    ['6.3-preview-2', 'solo', 'fifth'],
  ]) {
    const dir = prepare(root, ['example', version, mode, id])
    fs.writeFileSync(path.join(dir, 'package.json'), 'not executable')
    assert.equal(archive(root).get(id), path.join(root, 'games', 'example', version, mode, id))
  }
  assert.throws(() => prepare(root, ['other', '1', 'solo', 'second']), /Duplicate/)
  fs.mkdirSync(path.join(root, 'games/example/6/team/second'), { recursive: true })
  assert.throws(() => archive(root), /Duplicate/)
})

test('reject ambiguous folders, path traversal, private files and symlinks', (t) => {
  const root = fixture(t)
  const parts = ['example', '6.3', 'solo', 'test']
  for (const [i, value] of ['../outside', '..', 'other', 'Bad Name'].entries()) {
    assert.throws(() => prepare(root, parts.with(i, value)), /Invalid/)
  }
  const dir = prepare(root, parts)
  for (const name of ['node_modules', '.env.local', 'TASK.md', 'receipt.json', 'events.ndjson', 'captures']) {
    const file = path.join(dir, name)
    fs.writeFileSync(file, 'private')
    assert.throws(() => archive(root), /Unexpected/)
    fs.unlinkSync(file)
  }
  fs.symlinkSync(root, path.join(dir, 'linked'), 'dir')
  assert.throws(() => archive(root), /Unexpected/)
  fs.symlinkSync(root, path.join(root, 'games', 'alias'), 'dir')
  assert.throws(() => prepare(root, ['alias', '2', 'team', 'new']), /plain directory/)
  assert.equal(fs.existsSync(path.join(root, '2')), false)
})
