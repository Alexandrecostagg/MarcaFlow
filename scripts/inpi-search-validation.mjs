import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { firebaseConfig } from '../public/firebase-config.js';

export function searchConfiguration(value) {
  const config = typeof value === 'string' ? JSON.parse(value) : value;
  assert.match(config?.validationId || '', /^[a-f0-9-]{36}$/i, 'Identificação da validação inválida.');
  assert.match(config.number || '', /^\d{6,20}$/, 'Número de processo inválido.');
  assert.ok(typeof config.brand === 'string' && config.brand.trim().length >= 2 && config.brand.length <= 120, 'Termo de marca inválido.');
  assert.ok(config.brand.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]/gi, '').length >= 2, 'Termo de marca sem caracteres pesquisáveis.');
  assert.ok(Array.isArray(config.classes) && config.classes.length > 0 && config.classes.length <= 45 && config.classes.every(c => /^(?:[1-9]|[1-3]\d|4[0-5])$/.test(c)), 'Classes inválidas.');
  return { validationId: config.validationId, number: config.number, brand: config.brand.trim(), classes: [...new Set(config.classes)] };
}

// Real public Pages API + genuine temporary Firebase identity. No Firestore writes,
// import commands, provider inference, paid plan or local service dependency.
export async function validateInpiSearch({ query, snapshot, positiveNumber, base = 'https://marcaflow.pages.dev', fetchImpl = fetch }) {
  const config = searchConfiguration(query), origin = new URL(base);
  assert.ok(origin.protocol === 'https:' && (origin.hostname === 'marcaflow.pages.dev' || /^[a-z0-9-]+\.marcaflow\.pages\.dev$/.test(origin.hostname)) && !origin.username && !origin.password, 'Destino fora do MarcaFlow.');
  assert.equal(firebaseConfig.projectId, 'marcaflow-inpi');
  assert.match(positiveNumber || '', /^\d{6,20}$/);
  assert.equal(snapshot.macRequired, false);
  assert.ok(snapshot.range?.imported > 0 && snapshot.range.imported + snapshot.range.remaining === snapshot.range.expected);
  let account, removed = false;
  const details = {};
  async function identity(action, payload) {
    const response = await fetchImpl(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${firebaseConfig.apiKey}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(`Identidade de validação ${action}: HTTP ${response.status}.`);
    return result;
  }
  async function search(payload) {
    const response = await fetchImpl(new URL('/api/inpi-search', origin).href, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${account.idToken}` },
      body: JSON.stringify({ ...payload, limit: 30 }), redirect: 'error', signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`Busca autenticada: HTTP ${response.status}.`);
    const result = await response.json();
    assert.equal(result.fallback, false, 'Busca não consultou o índice próprio.');
    assert.ok(Array.isArray(result.results) && result.results.length <= 30 && Number.isInteger(result.total) && result.total === result.results.length, 'Resposta de busca inconsistente.');
    assert.match(String(result.lastRpi || ''), /^\d+$/);
    return result;
  }
  try {
    account = await identity('signUp', { email: `qa-inpi-${randomUUID()}@example.invalid`, password: randomBytes(32).toString('base64url'), returnSecureToken: true });
    assert.ok(account.idToken, 'Identidade temporária sem token.');
    const control = await search({ number: positiveNumber });
    assert.ok(control.results.some(r => r.number === positiveNumber), 'Registro público de controle não encontrado.');
    for (const [key, payload] of [['number', { number: config.number }], ['brand', { brand: config.brand }], ['brandClass', { brand: config.brand, classes: config.classes }]]) {
      details[key] = await search(payload);
      if (key === 'number') assert.ok(details[key].results.every(r => r.number.startsWith(config.number)), 'Busca numérica retornou processo divergente.');
    }
  } finally {
    if (account?.idToken) {
      // A lost cleanup response can mean the identity was already removed.
      let failure;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { await identity('delete', { idToken: account.idToken }); removed = true; break; } catch (error) { failure = error; }
      }
      if (!removed) throw failure;
    }
  }
  const normalize = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const matches = new Set([...details.brand.results, ...details.brandClass.results].filter(r => normalize(r.brand).includes(normalize(config.brand))).map(r => r.number));
  const summary = { validationId: config.validationId, status: 'passed', checkedAt: new Date().toISOString(),
    catalogCompleted: snapshot.completed === true, catalogCompletedAt: snapshot.completedAt || null,
    macRequired: false, authenticated: true, fallback: false, positiveControlFound: true, syntheticAccountRemoved: removed,
    lastRpi: details.number.lastRpi, numberFound: details.number.results.some(r => r.number === config.number), brandNameFound: matches.size > 0, brandNameMatchCount: matches.size,
    queryCounts: Object.fromEntries(Object.entries(details).map(([key, result]) => [key, result.results.length])) };
  return { summary, details };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes('--execute')) { console.log('Use --execute com INPI_COMPLETION_SEARCH ou --query-file. Identidade sintética removida ao final; sem importação ou IA.'); process.exit(0); }
  const option = name => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined;
  const query = searchConfiguration(option('--query-file') ? fs.readFileSync(option('--query-file'), 'utf8') : process.env.INPI_COMPLETION_SEARCH);
  const response = await fetch('https://marcaflow.pages.dev/api/inpi-history', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const snapshot = await response.json();
  const positiveNumber = JSON.parse(fs.readFileSync(new URL('../ops/inpi-cloud.json', import.meta.url))).smokeNumber;
  const result = await validateInpiSearch({ query, snapshot, positiveNumber });
  if (option('--report')) { fs.writeFileSync(option('--report'), JSON.stringify({ snapshot, ...result }, null, 2) + '\n', { mode: 0o600 }); fs.chmodSync(option('--report'), 0o600); }
  console.log(JSON.stringify(result.summary));
}
