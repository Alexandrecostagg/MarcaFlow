import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('public');
const emulators = process.argv.includes('--emulators');
const storageQa = process.argv.includes('--storage-qa');
if (storageQa && !emulators) throw new Error('--storage-qa exige --emulators.');
const port = Number(process.env.PORT || (emulators ? 3400 : 3000));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
const policy = (await fs.readFile(path.join(root, '_headers'), 'utf8')).split('\n').filter(line => line.startsWith('  ')).map(line => { const colon = line.indexOf(':'); return [line.slice(2, colon), line.slice(colon + 1).trim()]; });
http.createServer(async (request, response) => {
  for (const [name, value] of policy) response.setHeader(name, emulators && name === 'Content-Security-Policy' ? value.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:9099 http://127.0.0.1:8088 ws://127.0.0.1:8088") : value);
  try {
    const url = new URL(request.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (storageQa && (pathname === '/' || pathname.endsWith('.html')) && url.searchParams.get('emulator') !== '1') {
      url.searchParams.set('emulator', '1');
      response.writeHead(302, { Location: url.pathname + url.search }); response.end(); return;
    }
    if (storageQa && pathname === '/__qa__/storage.js') {
      response.setHeader('Content-Type', types['.js']);
      response.end(await fs.readFile('tests/browser/storage-quota.js')); return;
    }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    let content = await fs.readFile(file);
    if (storageQa && file === path.join(root, 'index.html')) content = content.toString().replace('</body>', '<script type="module" src="/__qa__/storage.js"></script></body>');
    response.end(content);
  } catch { response.writeHead(404); response.end('Not Found'); }
}).listen(port, '127.0.0.1', () => console.log(`MarcaFlow local: http://127.0.0.1:${port}`));
