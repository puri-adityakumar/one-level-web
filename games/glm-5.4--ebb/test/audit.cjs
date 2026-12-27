// Numeric frame audit for a sightless author: prints a per-category coverage map,
// a luminance map and brightness statistics for a set of camera poses.
const { chromium } = require('playwright');
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const here = __dirname;
const res = esbuild.buildSync({ entryPoints: [path.join(here, 'visual-entry.js')], bundle: true, format: 'iife', minify: true, write: false, logLevel: 'error' });
const shell = fs.readFileSync(path.join(here, '..', 'src', 'shell.html'), 'utf8');
const html = shell.replace('/*__BUNDLE__*/', () => res.outputFiles[0].text);
fs.writeFileSync(path.join(here, 'visual.html'), html);

(async () => {
  const views = JSON.parse(process.argv[2] || '[]');
  const quality = process.argv[3] || 'test';
  const save = process.argv.includes('--save');
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('pageerror: ' + e.message + '\n' + (e.stack||'').split('\n').slice(0,4).join('\n')); });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { errors.push(m.type() + ': ' + m.text().slice(0, 300)); console.log(m.type() + ': ' + m.text().slice(0, 400)); } });
  const t0 = Date.now();
  for (const v of views) {
    const params = new URLSearchParams(v.q || {});
    if (!params.has('quality')) params.set('quality', quality);
    await page.goto('file://' + path.join(here, 'visual.html') + '?' + params.toString());
    await page.waitForFunction(() => window.__ready === true, null, { timeout: parseInt(process.env.AUDIT_TIMEOUT || '60000') }).catch((e) => { console.log('WAIT FAILED: ' + e.message.split('\n')[0]); });
    if (!(await page.evaluate(() => typeof window.__audit === 'function'))) { console.log('SKIP ' + (v.name || '') + ': page not ready'); continue; }
    const out = await page.evaluate((o) => window.__audit(o), v.opts || {});
    const name = v.name || v.q.cam || 'view';
    console.log(`\n=== ${name}  q=${params.toString()}  stats ${JSON.stringify(out.stats)}`);
    console.log('counts ' + Object.entries(out.counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}:${(100 * n / out.cats.length / out.cats[0].length).toFixed(1)}%`).join(' '));
    console.log(out.cats.join('\n'));
    if (v.luma) console.log('--- luminance\n' + out.lumaMap.join('\n'));
    if (v.save || save) { await page.screenshot({ path: path.join(here, '..', 'captures', (v.saveName || name.replace(/\W+/g, '-')) + '.png') }); }
  }
  console.log(`\n[done in ${((Date.now() - t0) / 1000).toFixed(1)}s]`);
  if (errors.length) { console.log('ERRORS/WARNINGS:'); for (const e of [...new Set(errors)].slice(0, 30)) console.log('  ' + e); }
  await browser.close();
})();
