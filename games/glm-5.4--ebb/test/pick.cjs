const { chromium } = require('playwright');
const esbuild = require('esbuild'); const fs = require('fs'); const path = require('path');
const here = __dirname;
const res = esbuild.buildSync({ entryPoints: [path.join(here, 'visual-entry.js')], bundle: true, format: 'iife', minify: true, write: false, logLevel: 'error' });
const html = fs.readFileSync(path.join(here, '..', 'src', 'shell.html'), 'utf8').replace('/*__BUNDLE__*/', () => res.outputFiles[0].text);
fs.writeFileSync(path.join(here, 'visual.html'), html);
(async () => {
  const q = process.argv[2] || 'cam=0,1.62,-27&look=n';
  const picks = JSON.parse(process.argv[3] || '[]');
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.goto('file://' + path.join(here, 'visual.html') + '?' + q);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  for (const [nx, ny] of picks) console.log(`pick(${nx},${ny}) ` + JSON.stringify(await page.evaluate(([x, y]) => window.__pick(x, y), [nx, ny])));
  if (process.argv[4] === 'objs') console.log(JSON.stringify(await page.evaluate(() => window.__objs()), null, 0).replace(/},{/g, '},\n{'));
  await browser.close();
})();
