import { normalizeCnpj } from '../../../public/cnpj.js';
import { clean, normalize, searchRecord, dispatchRule } from './domain.js';
import { RequestError } from './errors.js';
import { lookupJob, lookupStatus } from './owner-lookup.js';

const DAY = 86400000;
const iso = ms => new Date(ms).toISOString();
export function profileSchema(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS process_profiles(number TEXT PRIMARY KEY,document TEXT NOT NULL,owner TEXT NOT NULL,payload TEXT NOT NULL,next_check_at TEXT NOT NULL,last_error TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS profile_document ON process_profiles(document,number);
    CREATE INDEX IF NOT EXISTS profile_refresh ON process_profiles(next_check_at,number);`);
}
export function sourceUrl(value, number) {
  let url; try { url = new URL(value); } catch { throw new RequestError('Fonte de processo inválida.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'marcas.app' || url.port || url.username || url.password || url.search || url.hash || !new RegExp(`^/marcas/${number}/[a-z0-9-]+-${number}/$`).test(url.pathname)) throw new RequestError('Fonte de processo não autorizada.');
  return url.href;
}
function text(html = '') {
  return clean(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&(?:amp|quot|apos|lt|gt|nbsp);/g, s => ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' }[s])));
}
function date(raw) {
  if (!raw) return '';
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  if (!m) throw new Error('Data da fonte inválida.');
  const result = `${m[3]}-${m[2]}-${m[1]}`;
  if (new Date(result + 'T00:00:00Z').toISOString().slice(0, 10) !== result) throw new Error('Data da fonte inválida.');
  return result;
}
export function parseProfile(html, { number, owner, url }, now = Date.now()) {
  if (typeof html !== 'string' || html.length > 512000) throw new Error('Página de processo acima do limite.');
  const facts = {};
  for (const m of html.matchAll(/<div class="rotulo">([^<]+)<\/div>\s*<div class="valor">([\s\S]*?)<\/div>/g)) facts[text(m[1])] = text(m[2]);
  const ficha = html.match(/<dl class="ficha">([\s\S]*?)<\/dl>/)?.[1] || '';
  const field = label => text(new RegExp(`<dt>${label}</dt>\\s*<dd>([\\s\\S]*?)</dd>`).exec(ficha)?.[1]);
  const holders = field('Titular').replace(/\s*\([A-Z]{2}\)$/, '');
  const brand = text(html.match(/<h1 class="titulo-processo">([\s\S]*?)<\/h1>/)?.[1]);
  if (facts['Nº do processo'] !== number || !brand || normalize(holders) !== normalize(owner) || !['Registrada', 'Indeferida ou arquivada', 'Em andamento', 'Em exame', 'Extinta'].includes(facts['Situação'])) throw new Error('Página não confirma o processo ou o titular.');
  const timeline = html.match(/<ol class="timeline">([\s\S]*?)<\/ol>/)?.[1] || '';
  const history = [...timeline.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, part]) => {
    const when = /<div class="quando"><b>([^<]+)<\/b>\s*· RPI (\d+)<\/div>/.exec(part);
    const event = /<div class="evento">([\s\S]*?)<\/div>/.exec(part)?.[1] || '';
    if (!when || !event) throw new Error('Histórico da fonte inválido.');
    return { publication_date: date(when[1]), rpi: when[2], dispatch_code: text(event.match(/<a class="cod"[^>]*>([^<]+)<\/a>/)?.[1]), dispatch_name: text(event.replace(/<a\b[\s\S]*?<\/a>/g, '')), complementary_text: text(part.match(/<p class="complemento">([\s\S]*?)<\/p>/)?.[1]), sourceUrl: url };
  });
  const registrationDate = date(facts['Concessão']), expiryDate = date(facts['Vigência até']);
  if (facts['Situação'] === 'Registrada' && (!registrationDate || !expiryDate)) throw new Error('Registro sem datas verificáveis.');
  return { number, brand, holders, presentation: field('Apresentação'), attorney: field('Procurador'),
    classes: [...new Set([...html.matchAll(/<a class="ncl"[^>]*>NCL (\d+)<\/a>/g)].map(m => m[1]))],
    specification: [...html.matchAll(/<p class="espec">([\s\S]*?)<\/p>/g)].map(m => text(m[1])).join('; '),
    status: facts['Situação'], filingDate: date(facts['Depósito']), registrationDate, expiryDate, history,
    historyNote: history.length ? '' : 'A fonte consultada não exibe movimentações desde 2021; o histórico anterior não está disponível nesta consulta.',
    source: { name: 'MarcasApp', url, kind: 'public-catalog', checkedAt: iso(now), officialConfirmed: false } };
}
export async function downloadProfile(input, fetchImpl = fetch) {
  const url = sourceUrl(input.url, input.number);
  const response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) { await response.body?.cancel(); throw new Error('Fonte complementar indisponível.'); }
  const reader = response.body.getReader(); let html = '', size = 0; const decoder = new TextDecoder();
  try { while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 512000) throw new Error('Página acima do limite.'); html += decoder.decode(value, { stream: true }); } html += decoder.decode(); }
  finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  return parseProfile(html, { ...input, url });
}
function canWrite(c, rows) {
  const budget = c.meta('writeBudget', {});
  return (budget.day === iso(Date.now()).slice(0, 10) ? budget.rows : 0) + rows + 32 < 45000 && c.sql.databaseSize < 750000000;
}
export async function importProfiles(c, input) {
  const document = normalizeCnpj(input.document), owner = clean(input.owner);
  if (!document || !owner || owner.length > 200 || !Array.isArray(input.processes) || !input.processes.length || input.processes.length > 10) throw new RequestError('Informe CNPJ, titular e até dez processos.');
  const evidence = input.evidence;
  if (!Array.isArray(evidence) || !evidence.length || evidence.length > 5 || evidence.some(e => { try { const u = new URL(e.url); return u.protocol !== 'https:' || !['revistas.inpi.gov.br', 'trademarkiq.com.br'].includes(u.hostname) || u.username || u.password || u.port || !e.note || clean(e.note).length > 300; } catch { return true; } })) throw new RequestError('Evidência do vínculo CNPJ/titular obrigatória.');
  const unique = new Set();
  for (const p of input.processes) {
    if (!/^\d{9}$/.test(p.number) || unique.has(p.number)) throw new RequestError('Processos inválidos ou repetidos.');
    unique.add(p.number); sourceUrl(p.url, p.number);
    const old = c.sql.exec('SELECT document,owner FROM process_profiles WHERE number=?', p.number).toArray()[0];
    if (old && (old.document !== document || normalize(old.owner) !== normalize(owner))) throw new RequestError('Vínculo existente divergente; revisão obrigatória.', 409);
  }
  const reservation = input.processes.length * 4 + 4;
  if (!canWrite(c, reservation)) throw new RequestError('Complementação aguarda margem gratuita.', 429);
  const payloads = await Promise.all(input.processes.map(p => downloadProfile({ ...p, owner })));
  const recoveryBookmark = await c.recoveryBookmark();
  return c.mutate(() => {
    for (const profile of payloads) c.write('INSERT INTO process_profiles(number,document,owner,payload,next_check_at,last_error) VALUES(?,?,?,?,?,?) ON CONFLICT(number) DO UPDATE SET payload=excluded.payload,next_check_at=excluded.next_check_at,last_error=excluded.last_error', profile.number, document, owner, JSON.stringify({ ...profile, ownershipEvidence: evidence.map(e => ({ url: e.url, note: clean(e.note) })), ownershipCheckedAt: iso(Date.now()) }), iso(Date.now() + DAY), '');
    return { imported: payloads.length, recoveryBookmark, numbers: payloads.map(p => p.number) };
  }, { maxRows: reservation, storageCeiling: 750000000 });
}
export async function refreshProfile(c) {
  if (!canWrite(c, 8)) return;
  const row = c.sql.exec('SELECT * FROM process_profiles WHERE next_check_at<=? ORDER BY next_check_at,number LIMIT 1', iso(Date.now())).toArray()[0];
  if (!row) return;
  const old = JSON.parse(row.payload);
  try {
    const profile = await downloadProfile({ number: row.number, owner: row.owner, url: old.source.url });
    c.mutate(() => { c.write('UPDATE process_profiles SET payload=?,next_check_at=?,last_error=? WHERE number=?', JSON.stringify({ ...profile, ownershipEvidence: old.ownershipEvidence, ownershipCheckedAt: old.ownershipCheckedAt }), iso(Date.now() + DAY), '', row.number); return {}; }, { maxRows: 8, storageCeiling: 750000000 });
  } catch {
    c.mutate(() => { c.write('UPDATE process_profiles SET next_check_at=?,last_error=? WHERE number=?', iso(Date.now() + DAY / 4), 'Fonte complementar indisponível; última conferência preservada.', row.number); return {}; }, { maxRows: 8 });
  }
}
export function profileResult(c, row, indexed, catalogueDate) {
  const p = JSON.parse(row.payload);
  const official=p.source.kind==='official-register';
  const needsIndex=!official||(catalogueDate??c.meta('status').lastPublicationDate)>p.source.checkedAt.slice(0,10);
  const indexedRecord=indexed||(needsIndex?c.record(row.number):null);
  const r=official && (!indexedRecord || indexedRecord.last_publication_date<=p.source.checkedAt.slice(0,10)) ? null : indexedRecord;
  const history = [...p.history, ...(r?.history || []).map(h => ({ ...h, sourceUrl: `https://revistas.inpi.gov.br/pdf/Marcas${h.rpi}.pdf` }))].sort((a, b) => b.publication_date.localeCompare(a.publication_date) || Number(b.rpi) - Number(a.rpi));
  const seen = new Set(), timeline = history.filter(h => { const key = `${h.rpi}:${h.dispatch_code}`; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 100);
  const last = timeline[0];
  const newerOfficial = r && r.last_publication_date > (p.history[0]?.publication_date || p.registrationDate || p.filingDate);
  const ownershipNeedsReview = Boolean(r?.holders && normalize(r.holders) !== normalize(p.holders)) || Boolean(official && !p.holderNames?.some(name=>(p.lookupOwnerAliases||[row.owner]).some(alias=>normalize(alias)===normalize(name))));
  const officialStatus = newerOfficial ? dispatchRule(r.last_dispatch_name).status : '';
  const expiryDate = r?.expiry_date || p.expiryDate;
  return { ...searchRecord(r || { number: p.number, brand: p.brand, holders: p.holders, classes: p.classes, presentation: p.presentation }, '', []),
    brand: r?.brand || p.brand, holders: r?.holders || p.holders, ownerDocument: row.document, ownershipNeedsReview,
    status: officialStatus || (newerOfficial ? 'A confirmar após o último despacho' : p.status), statusSource: newerOfficial ? 'RPI importada' : p.source.name,
    filingDate: r?.filing_date || p.filingDate, registrationDate: r?.registration_date || p.registrationDate, expiryDate,
    expirySource: r?.expiry_date ? 'RPI importada' : p.source.name,
    expiryNeedsReview: Boolean(expiryDate && expiryDate < iso(Date.now()).slice(0, 10)),
    classes: r?.classes ? searchRecord(r, '', []).classes : p.classes,
    specification: p.specification, disclaimer: p.disclaimer || '', lastRpi: last?.rpi || '', lastPublicationDate: last?.publication_date || '', lastDispatchCode: last?.dispatch_code || '', lastDispatchName: last?.dispatch_name || '',
    timeline, historyNote: p.historyNote, source: p.source, ownershipEvidence: p.ownershipEvidence, ownershipCheckedAt: p.ownershipCheckedAt,
    refreshWarning: row.last_error || '', stale: Date.now() - Date.parse(p.source.checkedAt) > 2 * DAY,
    legacyClasses:p.legacyClasses||[], coverage: official ? 'official-cnpj-query-and-imported-rpis' : 'known-processes-and-imported-rpis', officialConfirmed: official };
}
export function searchOwner(c, url) {
  const document = normalizeCnpj(url.searchParams.get('cnpj'));
  if (!document) throw new RequestError('Informe um CNPJ válido.');
  const after = url.searchParams.get('after') || '';
  if (after && !/^\d{9}$/.test(after)) throw new RequestError('Paginação inválida.');
  const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit')) || 30));
  const job=lookupJob(c,document),completed=job?.status==='completed';
  const rows = c.sql.exec(`SELECT p.number,p.payload,p.last_error,l.document,l.owner FROM owner_process_links l JOIN process_profiles p ON p.number=l.number WHERE l.document=? AND l.number>? AND (?=0 OR l.query_id=?)
    UNION ALL SELECT p.number,p.payload,p.last_error,p.document,p.owner FROM process_profiles p WHERE p.document=? AND p.number>? AND ?=0 AND NOT EXISTS(SELECT 1 FROM owner_process_links l WHERE l.document=? AND l.number=p.number)
    ORDER BY number LIMIT ?`,document,after,completed?1:0,job?.id||'',document,after,completed?1:0,document,limit+1).toArray();
  const catalogue=c.meta('status');
  const results = rows.slice(0, limit).map(row => profileResult(c, row,undefined,catalogue.lastPublicationDate));
  return { query: '', number: '', document, classes: [], total: results.length, results, nextCursor: rows.length > limit ? results.at(-1).number : null,
    lookup:lookupStatus(c,document),lastRpi: catalogue.lastRpi, hosting: 'cloudflare-sqlite', macRequired: false, coverage: completed?'official-cnpj-query-and-imported-rpis':'known-processes-and-imported-rpis', completePortfolio: false };
}
