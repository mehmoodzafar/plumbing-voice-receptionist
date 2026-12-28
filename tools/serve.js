// Small static server for docs/. Local use only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../docs/', import.meta.url));
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.txt': 'text/plain' };
export const server = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  const a = m ? +m[1] : 0; const b = m && m[2] ? +m[2] : size - 1;
  r.writeHead(m ? 206 : 200, { 'content-type': TYPE[path.extname(f)] ?? 'application/octet-stream', 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
  fs.createReadStream(f, { start: a, end: b }).pipe(r);
});
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(4107, '127.0.0.1', () => console.log('http://127.0.0.1:4107'));
