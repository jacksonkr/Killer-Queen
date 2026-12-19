// Zero-dependency static file server for local development: `npm start`.
// The game itself is a static site; any static host works in production.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = ['index.html', 'css', 'js', 'vendor'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
  '.ico': 'image/x-icon',
};

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    const relative = normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '') || 'index.html';
    if (!PUBLIC.includes(relative.split(sep)[0]) || relative.includes('..')) throw new Error('not public');
    const body = await readFile(join(ROOT, relative));
    res.writeHead(200, {
      'Content-Type': TYPES[extname(relative)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}).listen(PORT, () => {
  console.log(`Lanternfall is running at http://localhost:${PORT}`);
});
