import { pathToFileURL } from 'node:url';
import fs from 'node:fs';

const base = 'https://marcaflow.pages.dev';
// Não consulta dados, não usa chaves e não envia conteúdo recebido aos logs.
export async function monitorProduction({ fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const probes = [
    { name: 'site', path: '/', status: 200, valid: async response => (await response.text()).includes('<title>MarcaFlow') },
    { name: 'liveness', path: '/api/health', status: 200, valid: async response => (await response.json()).status === 'ok' },
    { name: 'inpi-readiness', path: '/api/inpi-health', status: 200, valid: async response => (await response.json()).status === 'ok' },
    { name: 'build', path: '/build-info.json', status: 200, valid: async response => {
      const value = await response.json();
      return typeof value.version === 'string' && /^[a-f0-9]{40}$/.test(value.commit) && /^[a-f0-9]{64}$/.test(value.sourceHash);
    } },
    { name: 'anonymous-agent', path: '/api/agent', status: 401, options: { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' } }
  ];
  const checks = await Promise.all(probes.map(async probe => {
    const started = Date.now();
    try {
      const response = await fetchImpl(base + probe.path, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs), ...probe.options });
      const ok = response.status === probe.status && (!probe.valid || await probe.valid(response));
      const warning = ok && probe.name === 'inpi-readiness' && response.headers?.get('x-catalog-budget') === 'near-limit';
      return { name: probe.name, ok, ...(warning ? { warning: 'catalog-budget-80' } : {}), status: response.status, durationMs: Date.now() - started };
    } catch (error) {
      return { name: probe.name, ok: false, reason: ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout' : 'request-or-format-error', durationMs: Date.now() - started };
    }
  }));
  return { checkedAt: new Date().toISOString(), url: base, ok: checks.every(check => check.ok), checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await monitorProduction();
  if (process.argv.includes('--output')) {
    const target = process.argv[process.argv.indexOf('--output') + 1];
    if (!target || target.startsWith('--')) throw new Error('Informe um arquivo após --output.');
    fs.writeFileSync(target + '.tmp', JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(target + '.tmp', target);
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.checks.some(check => check.warning === 'catalog-budget-80'))
    console.warn('::warning title=Consumo do catálogo INPI::Um limite interno chegou a 80%. Confira os contadores privados e o uso compartilhado na Cloudflare.');
  if (!report.ok) process.exitCode = 1;
}
