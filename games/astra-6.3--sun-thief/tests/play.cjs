// Replay a keyboard run through the bundled build. No access to player or game state.
// A controlled frame clock lets the same inputs work on software-rendered Chromium.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const inputs = require('./keys.json')
async function check() {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline: true })
    const errors = []
    page.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    page.on('console', (e) => {
      if (e.type() === 'error') {
        console.error(e.text())
        errors.push(e.text())
      }
    })
    await page.addInitScript(() => {
      let cb,
        now = 0
      window.requestAnimationFrame = (f) => (cb = f)
      window.advanceTo = (time, display = false) => {
        // Skip GPU submission on intermediate frames. Keep simulation and UI running.
        const gl = WebGL2RenderingContext.prototype
        const old = [
          gl.drawArrays,
          gl.drawElements,
          gl.drawArraysInstanced,
          gl.drawElementsInstanced,
          gl.clear,
        ]
        if (!display)
          gl.drawArrays =
            gl.drawElements =
            gl.drawArraysInstanced =
            gl.drawElementsInstanced =
            gl.clear =
              () => {}
        while (time > now) {
          now = Math.min(time, now + 50)
          cb(now)
        }
        if (display) cb(now)
        ;[gl.drawArrays, gl.drawElements, gl.drawArraysInstanced, gl.drawElementsInstanced, gl.clear] = old
      }
    })
    await page.goto(pathToFileURL(process.cwd() + '/index.html').href)
    const tick = (time) => page.evaluate((n) => advanceTo(n), time)
    const snap = async (name) => {
      if (!process.env.SHOTS) return
      await page.evaluate(() => advanceTo(0, true))
      await page.screenshot({ path: 'captures/' + name + '.png' })
    }
    const text = (id) => page.locator('#' + id).textContent()
    const checkText = async (id, contains) => assert.match(await text(id), contains)
    let n = 0
    const clean = !!process.env.CLEAN
    for (const [time, action, key] of inputs) {
      if (clean && time >= 27746.7 && time < 45756.7) continue
      await tick(time)
      if (time === 230) await snap('title')
      if (time === 896.7) await snap('start')
      if (time === 13196.7) await snap('climb')
      if (time === 23896.7) await snap('summit')
      if (time === 25296.7) {
        await checkText('goal', /Sun stolen/)
        await checkText('score', /13 \/ 13/)
        console.log('Picked up the sun with all seals')
        await tick(26270)
        await snap('turn')
      }
      if (time === 27746.7) {
        await checkText('goal', /Light 5/)
        await snap('ready')
      }
      if (time === 45256.7) {
        await checkText('heading', /Gate sealed/)
        console.log('Flight failure')
      }
      if (time === 45756.7 && action === 'press') await checkText('goal', /Light 5/)
      if (time === 48706.7) await snap('flight')
      if (time === 52856.7) await snap('escape')
      if (time === 57356.7) {
        await checkText('heading', /Escaped/)
        await checkText('results', /9 \/ 9/)
        if (clean) await checkText('overline', /Perfect heist/)
        await snap('win')
        console.log(clean ? 'Perfect heist' : 'Retry successful with all rings')
      }
      await page.keyboard[action](key)
      n++
    }
    await tick(57456.7)
    await checkText('goal', /Steal the sun/)
    await checkText('score', /0 \/ 13/)
    await page.keyboard.down('ArrowUp')
    await tick(57556.7)
    await page.keyboard.press('Escape')
    await page.keyboard.up('ArrowUp')
    await checkText('heading', /Paused/)
    const time = await text('timer')
    await tick(59600)
    assert.equal(await text('timer'), time)
    await page.setViewportSize({ width: 1000, height: 740 })
    await page.keyboard.press('Escape')
    await page.keyboard.down('ArrowRight')
    await tick(61700)
    await page.keyboard.up('ArrowRight')
    await checkText('pop', /Try again/)
    assert.ok(await page.locator('#pop').isVisible())
    await page.keyboard.press('m')
    assert.match(await page.locator('#audioButton').getAttribute('aria-label'), /Unmute/)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    assert.ok(await page.locator('#overlay').isVisible())
    await page.locator('#restart').click()
    await tick(62000)
    await checkText('score', /0 \/ 13/)
    console.log(
      'Restart, pause, resize, fall recovery, mute and focus handling passed.',
      n,
      'replay events.',
    )
    // Revisit the first checkpoint and deliberately walk off to the side.
    for (const [time, action, key] of inputs.slice(1)) {
      if (time > 8496.7) break
      await tick(62000 + time - 230)
      await page.keyboard[action](key)
    }
    await tick(70480)
    await checkText('pop', /Checkpoint/)
    await page.keyboard.down('d')
    await tick(72500)
    await page.keyboard.up('d')
    await checkText('pop', /Back at the shrine/)
    await checkText('score', /4 \/ 13/)
    console.log('Checkpoint recovery with retained seals passed')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
check().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
