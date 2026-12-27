// Local, dependency-free launcher. Only the game directory is served.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, resolve, sep } from 'node:path';

const root = fileURLToPath(new URL('./', import.meta.url));
const types = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.txt': 'text/plain',
  '.md': 'text/plain',
};
const server = createServer(async (req, res) => {
  try {
    let url = decodeURIComponent(new URL(req.url, 'http://localhost/').pathname);
    if (url === '/') url = '/index.html';
    const filename = resolve(root, '.' + url);
    const type = types[extname(filename)];
    if (!filename.startsWith(root) || !type || filename.split(sep).includes('.build')) throw Error();
    const contents = await readFile(filename);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(contents);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});
server.listen(0, '127.0.0.1', () =>
  console.log('Pearl Rush  http://127.0.0.1:' + server.address().port + '/'),
);
