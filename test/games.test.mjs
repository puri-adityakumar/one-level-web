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

test('one folder per run names the lead and distinct versioned helper models', (t) => {
  const root = fixture(t)
  for (const [models, id] of [
    ['astra-6', 'example'],
    ['astra-6.3', 'example-02'],
    ['astra-6.3+sol-6.2', 'example-03'],
    ['astra-6.3+sol-6.2', 'example-04'],
    ['deepseek-v4.1-flash-1214', 'another'],
    ['glm-5.4', '2026-12-27-sample'],
  ]) {
    const dir = prepare(root, [models, id])
    fs.writeFileSync(path.join(dir, 'package.json'), 'not executable')
    assert.equal(archive(root).get(id), path.join(root, 'games', models + '--' + id))
  }
  assert.throws(() => prepare(root, ['other-1', 'example']), /Duplicate/)
  fs.mkdirSync(path.join(root, 'games/other-1--example'))
  assert.throws(() => archive(root), /Duplicate/)
})

test('require a version for every model and keep the run ID unambiguous', (t) => {
  const root = fixture(t)
  for (const models of ['astra', 'astra-6+sol', 'team', 'astra-6+astra-6', 'astra-6+', '../x-1']) {
    assert.throws(() => prepare(root, [models, 'example']), /model names/)
  }
  for (const id of ['../outside', 'a--b', 'Bad Name', '']) {
    assert.throws(() => prepare(root, ['astra-6', id]), /Invalid/)
  }
  fs.mkdirSync(path.join(root, 'games/astra/6.3/team/example'), { recursive: true })
  assert.throws(() => archive(root), /MODELS/)
})

test('reject private files and symlinks', (t) => {
  const root = fixture(t)
  const dir = prepare(root, ['example-6.3', 'test'])
  for (const name of ['node_modules', '.env.local', 'TASK.md', 'receipt.json', 'events.ndjson', 'captures']) {
    const file = path.join(dir, name)
    fs.writeFileSync(file, 'private')
    assert.throws(() => archive(root), /Unexpected/)
    fs.unlinkSync(file)
  }
  fs.symlinkSync(root, path.join(dir, 'linked'), 'dir')
  assert.throws(() => archive(root), /Unexpected/)
  fs.symlinkSync(root, path.join(root, 'games', 'alias'), 'dir')
  assert.throws(() => prepare(root, ['other-2', 'new']), /plain directory/)
  assert.equal(fs.existsSync(path.join(root, 'games/other-2--new')), false)
})
