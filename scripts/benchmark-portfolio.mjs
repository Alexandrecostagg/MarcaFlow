// Medição reprodutível de JavaScript + DOM no JSDOM; não mede pintura ou INP/LCP.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { portfolioFixture } from '../tests/fixtures/portfolio.js';
const workspace = portfolioFixture();
const serialized = JSON.stringify({ format: 'marcaflow-backup', version: 2, workspace });
if (process.argv.includes('--export')) {
  const file = process.argv[process.argv.indexOf('--export') + 1];
  fs.writeFileSync(file, serialized, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ fixture: file, bytes: Buffer.byteLength(serialized), synthetic: true }));
} else {
  const dom = new JSDOM(fs.readFileSync('public/index.html', 'utf8'), { url: 'http://127.0.0.1:3500/' });
  for (const key of ['window', 'document', 'localStorage', 'MutationObserver', 'CustomEvent', 'FormData', 'DOMParser', 'getComputedStyle']) globalThis[key] = dom.window[key];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  globalThis.alert = () => {}; globalThis.confirm = () => true;
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const previousLog = console.log;
  try { console.log = () => {}; await import('../public/main.js?v=2026.12.01'); }
  finally { console.log = previousLog; }
  const store = await import('../public/store.js?v=2026.12.01');
  const { default: Backup } = await import('../public/backup.js?v=2026.12.01');
  await new Promise(resolve => setImmediate(resolve));
  clearInterval(Backup.timer);
  store.setData(workspace);
  const results = [];
  try {
    for (const view of ['clients', 'processes']) {
      dom.window.view = view; dom.window.query = ''; dom.window.render();
      const samples = [];
      for (let run = 0; run < 5; run++) {
        const started = performance.now(); dom.window.render(); samples.push(performance.now() - started);
      }
      const sorted = [...samples].sort((a, b) => a - b), content = dom.window.document.getElementById('app-view');
      results.push({ view, medianMs: +sorted[2].toFixed(2), minMs: +sorted[0].toFixed(2), maxMs: +sorted[4].toFixed(2), renderedItems: content.querySelectorAll(view === 'clients' ? '.client-card' : '.process-row').length, domElements: content.querySelectorAll('*').length });
    }
    console.log(JSON.stringify({ environment: 'Node/JSDOM; synchronous render only, no layout/paint or Core Web Vitals', samplesPerView: 5, clients: workspace.clients.length, processes: workspace.processes.length, workspaceBytes: Buffer.byteLength(serialized), fixtureSha256: createHash('sha256').update(serialized).digest('hex'), results }, null, 2));
  } finally { store.workspaceSession.close(); dom.window.close(); }
}
