// Build: bundle src/main.js (three.js + game) into one self-contained index.html.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const dev = process.argv.includes('--dev');
const res = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !dev,
  sourcemap: false,
  target: 'es2020',
  write: false,
  legalComments: 'none',
  logLevel: 'warning',
});
const js = res.outputFiles[0].text;
const shell = fs.readFileSync(path.join(root, 'src/shell.html'), 'utf8');
const html = shell.replace('/*__BUNDLE__*/', () => js);
const out = path.join(root, 'index.html');
fs.writeFileSync(out + '.tmp', html);
fs.renameSync(out + '.tmp', out); // atomic: a test never loads a half-written file
console.log(`index.html written: ${(html.length / 1024).toFixed(0)} KB${dev ? ' (dev, unminified)' : ''}`);
