import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateInpiSearch } from './inpi-search-validation.mjs';

export const TRACKER = '<!-- marcaflow-inpi-history-watch-v1 -->';
export const COMPLETION = '<!-- marcaflow-inpi-history-complete-2890-2920-v1 -->';
const SNAPSHOT = '<!-- marcaflow-inpi-history-snapshot-v1 -->';
export function validateStatus(status, config, now = Date.now()) {
  const range = status?.range;
  if (status?.status !== 'ok' || status.hosting !== 'cloudflare-sqlite' || status.macRequired !== false || !Number.isInteger(status.totalProcesses) || status.totalProcesses <= 0) throw new Error('Progresso INPI indisponível.');
  const checked = Date.parse(status.checkedAt);
  if (!Number.isFinite(checked) || now - checked > 600000 || checked - now > 60000) throw new Error('Progresso INPI desatualizado.');
  if (!range || range.from !== config.from || range.to !== config.to || range.expected !== config.expected || !Number.isInteger(range.imported) || !Number.isInteger(range.remaining) || range.imported < 0 || range.remaining < 0 || range.imported + range.remaining !== config.expected) throw new Error('Cobertura INPI inconsistente.');
  if (!['running', 'waiting-retry', 'paused-budget', 'paused-storage', 'paused-user', 'completed'].includes(status.phase)) throw new Error('Estado INPI inválido.');
  const completed = status.phase === 'completed' && range.remaining === 0 && range.imported === config.expected;
  if (status.completed !== completed || (status.phase === 'completed' && !completed)) throw new Error('Conclusão INPI inconsistente.');
  // Seleção explícita também protege o registro público contra campos futuros.
  return { schemaVersion: 1, checkedAt: status.checkedAt, completed, phase: status.phase,
    range: { from: range.from, to: range.to, expected: range.expected, imported: range.imported, remaining: range.remaining },
    totalProcesses: status.totalProcesses, macRequired: false,
    eligibleAfter: status.eligibleAfter || null, completedAt: status.completedAt || null };
}
export function readSnapshot(body = '') {
  const raw = body.split(SNAPSHOT)[1]?.match(/```json\s*([\s\S]*?)```/)?.[1];
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function issueBody(snapshot, config) {
  const search = snapshot.searchValidation ? `\n\nValidação autenticada da busca: **${snapshot.searchValidation.status === 'passed' ? 'aprovada' : 'aguardando nova tentativa'}**. Dados da consulta não são publicados neste registro.` : '';
  return `${TRACKER}\n\n# Carga histórica INPI ${config.from}–${config.to}\n\n${snapshot.completed ? '**Importação concluída.**' : '**Importação em acompanhamento automático.**'}\n\nEdições: **${snapshot.range.imported}/${config.expected}**. Lacunas restantes: **${snapshot.range.remaining}**. Processos: **${snapshot.totalProcesses.toLocaleString('pt-BR')}**. Estado: **${snapshot.phase}**.${search}\n\nA carga usa o alarme persistente do Cloudflare e preserva as franquias gratuitas. O acompanhamento usa o monitor existente do GitHub, sem Mac, novo serviço pago ou credencial local. Pausas de orçamento são esperadas; a rotina retoma após a renovação diária.\n\n${SNAPSHOT}\n\n\`\`\`json\n${JSON.stringify(snapshot, null, 2)}\n\`\`\`\n\nFonte agregada: ${config.endpoint}\n`;
}
export function completionReceipt(receipt, snapshot, validationId) {
  if (!receipt || receipt.validationId !== validationId || receipt.status !== 'passed' || receipt.catalogCompleted !== true || receipt.catalogCompletedAt !== snapshot.completedAt || receipt.macRequired !== false || receipt.authenticated !== true || receipt.fallback !== false || receipt.positiveControlFound !== true || receipt.syntheticAccountRemoved !== true || typeof receipt.numberFound !== 'boolean' || !/^\d+$/.test(String(receipt.lastRpi || ''))) throw new Error('Validação de busca não comprovada.');
  const at = Date.parse(receipt.checkedAt);
  if (!Number.isFinite(at) || at > Date.now() + 60000 || (snapshot.completedAt && at < Date.parse(snapshot.completedAt))) throw new Error('Horário da validação inconsistente.');
  const queryCounts = {};
  for (const key of ['number', 'brand', 'brandClass']) { const count = receipt.queryCounts?.[key]; if (!Number.isInteger(count) || count < 0 || count > 30) throw new Error('Contagens da validação inválidas.'); queryCounts[key] = count; }
  if (!Number.isInteger(receipt.brandNameMatchCount) || receipt.brandNameMatchCount < 0 || receipt.brandNameMatchCount > 60 || receipt.brandNameFound !== (receipt.brandNameMatchCount > 0)) throw new Error('Correspondência nominal não comprovada.');
  return { validationId, status: 'passed', checkedAt: receipt.checkedAt, catalogCompleted: true, catalogCompletedAt: snapshot.completedAt,
    macRequired: false, authenticated: true, fallback: false, positiveControlFound: true, syntheticAccountRemoved: true, lastRpi: String(receipt.lastRpi), numberFound: receipt.numberFound, brandNameFound: receipt.brandNameFound, brandNameMatchCount: receipt.brandNameMatchCount, queryCounts };
}
export async function monitorInpiHistory({ config, token, execute = false, fetchImpl = fetch, validateCompletion }) {
  if (config.repository !== 'Alexandrecostagg/MarcaFlow' || config.endpoint !== 'https://marcaflow.pages.dev/api/inpi-history' || config.owner !== 'Alexandrecostagg' || config.issue !== 31 || config.from !== 2890 || config.to !== 2920 || config.expected !== 31) throw new Error('Destino do acompanhamento não autorizado.');
  if (!token) throw new Error('Token GitHub do workflow ausente.');
  const api = `https://api.github.com/repos/${config.repository}`;
  async function github(path, method = 'GET', body) {
    const response = await fetchImpl(api + path, { method, redirect: 'error', signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'x-github-api-version': '2022-11-28' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok) throw new Error(`GitHub do acompanhamento HTTP ${response.status}.`);
    return response.json();
  }
  const path = `/issues/${config.issue}`, issue = await github(path);
  if (issue.pull_request || !issue.body?.includes(TRACKER)) throw new Error('Issue de acompanhamento inválida.');
  const previous = readSnapshot(issue.body);
  const validationId = config.completionValidationId;
  if (validationId && !/^[a-f0-9-]{36}$/i.test(validationId)) throw new Error('Identificação de validação inválida.');
  const previousVerified = () => { try { return !validationId || Boolean(completionReceipt(previous?.searchValidation, previous, validationId)); } catch { return false; } };
  // Conclusão persistida: não continuar consultando o catálogo após encerrar.
  if (issue.state === 'closed' && previous?.completed === true && previous.range?.from === config.from && previous.range?.to === config.to && previous.range?.remaining === 0 && previous.range?.imported === config.expected && previousVerified()) return { completed: true, alreadyClosed: true };
  let response;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetchImpl(config.endpoint, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (response.ok) break;
      await response.body?.cancel();
    } catch { response = null; }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1500));
  }
  if (!response?.ok) throw new Error('Progresso público INPI indisponível; conclusão não confirmada.');
  const snapshot = validateStatus(await response.json(), config);
  if (!execute) return { ...snapshot, dryRun: true };
  let validationFailed = false;
  if (snapshot.completed && validationId) {
    try {
      try { snapshot.searchValidation = completionReceipt(previous?.searchValidation, snapshot, validationId); }
      catch { snapshot.searchValidation = completionReceipt(await validateCompletion?.(snapshot), snapshot, validationId); }
    } catch {
      snapshot.searchValidation = { validationId, status: 'failed', checkedAt: new Date().toISOString(), code: 'authenticated-search-unconfirmed' };
      validationFailed = true;
    }
  }
  await github(path, 'PATCH', { body: issueBody(snapshot, config), ...(validationFailed && issue.state === 'closed' ? { state: 'open' } : {}) });
  if (validationFailed) throw new Error('Edições importadas; validação autenticada da busca aguarda nova tentativa.');
  if (snapshot.completed) {
    let notified = false;
    for (let page = 1; ; page++) {
      const comments = await github(`${path}/comments?per_page=100&page=${page}`);
      if (comments.some(c => c.body?.includes(COMPLETION))) { notified = true; break; }
      if (comments.length < 100) break;
    }
    if (!notified) await github(`${path}/comments`, 'POST', { body: `${COMPLETION}\n\n@${config.owner} A importação histórica terminou: todas as **31 edições, RPIs 2890–2920**, estão no índice, sem lacunas nesse intervalo. Total conferido: **${snapshot.totalProcesses.toLocaleString('pt-BR')} processos**. A carga e o acompanhamento ocorreram em nuvem, com as franquias preservadas.${snapshot.searchValidation ? '\n\nA busca autenticada no MarcaFlow foi validada com controle positivo, sem IA e com a identidade temporária removida. O resultado das consultas consta nas contagens agregadas do snapshot; ausência de resultado não comprova disponibilidade de marca.' : ''}\n\nConferência: ${snapshot.checkedAt}. Fonte: ${config.endpoint}` });
    await github(path, 'PATCH', { state: 'closed', state_reason: 'completed' });
  }
  return snapshot;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(fs.readFileSync('ops/inpi-history-watch.json', 'utf8'));
  const validateCompletion = async snapshot => {
    const query = JSON.parse(process.env.INPI_COMPLETION_SEARCH || 'null');
    if (query?.validationId !== config.completionValidationId) throw new Error('Consulta de validação não configurada.');
    const positiveNumber = JSON.parse(fs.readFileSync('ops/inpi-cloud.json', 'utf8')).smokeNumber;
    return (await validateInpiSearch({ query, snapshot, positiveNumber })).summary;
  };
  const result = await monitorInpiHistory({ config, token: process.env.GH_TOKEN, execute: process.argv.includes('--execute'), validateCompletion });
  console.log(JSON.stringify(result));
}
