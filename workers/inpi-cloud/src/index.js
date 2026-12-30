import {watchSchema,watchRequest,watchBatch,reviewWatches} from './watches.js';
import { reportSchema, reportRequest, nextReportAt, advanceReport } from './report-jobs.js';
import { timingSafeEqual, createHash } from 'node:crypto';
import { DurableObject } from 'cloudflare:workers';
import { classes, clean, digits, phonetic, collision, compatible, tokens, indexTerms, searchRecord, rank, splitPack, dispatchRule, addDays } from './domain.js';
import { latestEdition, downloadEdition } from './rpi.js';
import { encodePack, decodePack } from './packs.js';
import { coverage, historyAdmission, publicHistory, tomorrowUtc, HISTORY_INTERVAL_MS } from './history.js';
import { RequestError } from './errors.js';
import { queueEdition, advanceEditionStage, mergeProcess, STAGE_INTERVAL_MS } from './staging.js';
import { profileSchema, importProfiles, refreshProfile, searchOwner, profileResult } from './profiles.js';
import { lookupSchema, enqueueLookup, advanceLookup, nextLookupAt } from './owner-lookup.js';
import { compareCompanies } from './comparison.js';

const MAX_BODY = 5 * 1024 * 1024;
const WRITE_BUDGET = 60000;
// Orçamentos internos do catálogo, compartilhados entre contas e renovados em UTC.
const DAILY_OPERATIONS = Object.freeze({ textSearch: 1000, portfolio: 100, comparison: 100 });
const json = (value, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
function authorized(request, env) {
  const expected = env.INPI_SERVICE_TOKEN;
  if (typeof expected !== 'string' || expected.length < 32) return false;
  const actual = request.headers.get('authorization') || '';
  const a = new TextEncoder().encode(actual), b = new TextEncoder().encode(`Bearer ${expected}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new RequestError('Payload acima do limite.', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError('JSON obrigatório.');
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > MAX_BODY) { await reader.cancel(); throw new RequestError('Payload acima do limite.', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const raw = new Uint8Array(size); let offset = 0;
  for (const c of chunks) { raw.set(c, offset); offset += c.length; }
  let value; try { value = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new RequestError('JSON inválido.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RequestError('Objeto JSON obrigatório.');
  return { raw, value };
}
// Um único catálogo durável: os blocos diminuem as gravações sem eliminar
// registros. FTS seleciona blocos; cada processo é filtrado individualmente.
export class InpiCatalog extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql; this.busy = false;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS packs (id INTEGER PRIMARY KEY, prefix TEXT NOT NULL UNIQUE, count INTEGER NOT NULL, payload TEXT NOT NULL, last_rpis TEXT);
      CREATE TABLE IF NOT EXISTS edition_stage (id INTEGER PRIMARY KEY, prefix TEXT NOT NULL, old_id INTEGER, input BLOB, output BLOB);
      CREATE VIRTUAL TABLE IF NOT EXISTS pack_fts USING fts5(terms, tokenize='unicode61 remove_diacritics 2');`);
    if (!this.sql.exec('PRAGMA table_info(packs)').toArray().some(c => c.name === 'last_rpis')) this.sql.exec('ALTER TABLE packs ADD COLUMN last_rpis TEXT');
    profileSchema(this.sql);
    lookupSchema(this.sql);
    reportSchema(this.sql);
    watchSchema(this.sql);
  }
  meta(key, fallback = null) { const row = this.sql.exec('SELECT value FROM meta WHERE key=?', key).toArray()[0]; return row ? JSON.parse(row.value) : fallback; }
  write(sql, ...args) {
    const cursor = this.sql.exec(sql, ...args), rows = cursor.toArray(); this.written += cursor.rowsWritten;
    if (this.written > this.maxWrites) throw new RequestError('Edição excede a reserva de gravações; transação cancelada.', 503, { code: 'edition-write-limit', reportedRows: this.written, rowLimit: this.maxWrites });
    if (this.storageCeiling && this.sql.databaseSize >= this.storageCeiling) throw new RequestError('Margem de armazenamento gratuito atingida; transação cancelada.', 507);
    return rows;
  }
  setMeta(key, value) { this.write('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value)); }
  chargeOperation(operation) {
    // Reserva antes do trabalho. Se a execução cair, não libera uma tentativa incerta.
    this.mutate(() => ({}), { operation, maxRows: 1 });
  }
  mutate(fn, { operation, reserve = 0, budgetCredit = 0, maxRows = Infinity, storageCeiling = 0 } = {}) {
    const day = new Date().toISOString().slice(0, 10), stored = this.meta('writeBudget', {});
    const used = Math.max(0, (stored.day === day ? stored.rows : 0) - budgetCredit);
    const known = stored.day === day ? stored.nativeRowsKnown ?? stored.rows : 0;
    if (used + reserve >= WRITE_BUDGET) throw new RequestError('Franquia de atualização reservada atingida; retomar no próximo dia UTC.', 429);
    const operations = stored.day === day ? { ...stored.operations } : {};
    if (operation) {
      const count = (operations[operation] ?? 0) + 1;
      if (!Object.hasOwn(DAILY_OPERATIONS, operation) || !Number.isSafeInteger(count) || count > DAILY_OPERATIONS[operation] || used >= WRITE_BUDGET - 1000)
        throw new RequestError('Limite diário da operação atingido. A cota é renovada à 0h UTC.', 429);
      operations[operation] = count;
    }
    this.written = 0; this.maxWrites = maxRows; this.storageCeiling = storageCeiling;
    const result = this.ctx.storage.transactionSync(() => {
      const value = fn();
      this.setMeta('writeBudget', { day, rows: used + this.written + 1 + reserve, nativeRowsKnown: known + this.written + 1, operations });
      // Inclui os índices, o próprio contador e as reservas ainda em aberto.
      if (used + this.written + reserve > WRITE_BUDGET)
        throw new RequestError('Gravação cancelada para preservar o limite diário do catálogo.', 429);
      return value;
    });
    return { ...result, rowsWritten: this.written, dailyRowsWritten: used + this.written + reserve };
  }
  putPack(prefix, records) {
    if (!/^\d{1,20}$/.test(prefix) || !records.length || records.length > 500 || records.some(r => !/^\d{1,20}$/.test(r.number) || !r.number.startsWith(prefix) || !Array.isArray(r.history))) throw new RequestError('Bloco do índice inválido.');
    const payload = encodePack(records), terms = indexTerms(records);
    const previous = this.sql.exec('SELECT id FROM packs WHERE prefix=?', prefix).toArray()[0];
    const oldTerms = previous ? this.sql.exec('SELECT terms FROM pack_fts WHERE rowid=?', previous.id).toArray()[0]?.terms : null;
    const changed = oldTerms !== terms;
    if (previous && changed) this.write('DELETE FROM pack_fts WHERE rowid=?', previous.id);
    const id = this.write('INSERT INTO packs(prefix,count,payload,last_rpis) VALUES(?,?,?,?) ON CONFLICT(prefix) DO UPDATE SET count=excluded.count,payload=excluded.payload,last_rpis=excluded.last_rpis RETURNING id', prefix, records.length, payload, JSON.stringify([...new Set(records.map(r => r.last_rpi))]))[0].id;
    if (changed) this.write('INSERT INTO pack_fts(rowid,terms) VALUES(?,?)', id, terms);
  }
  deletePack(prefix) {
    const row = this.sql.exec('SELECT id FROM packs WHERE prefix=?', prefix).toArray()[0];
    if (row) { this.write('DELETE FROM pack_fts WHERE rowid=?', row.id); this.write('DELETE FROM packs WHERE id=?', row.id); }
  }
  packFor(number) {
    const prefixes = Array.from({ length: number.length }, (_, i) => number.slice(0, i + 1));
    return prefixes.length ? this.sql.exec(`SELECT id,prefix,payload FROM packs WHERE prefix IN (${prefixes.map(() => '?').join(',')}) LIMIT 1`, ...prefixes).toArray()[0] : null;
  }
  record(number) { const pack = this.packFor(number); return pack ? decodePack(pack.payload).find(r => r.number === number) : null; }
  health() {
    const state = this.meta('status', {}), scheduler = this.meta('scheduler', {});
    return { ...state, ok: Boolean(state.ready && state.totalProcesses > 0), authRequired: true, hosting: 'cloudflare-sqlite', macRequired: false, coverage: 'imported-editions-only', coverageRange: state.ready ? coverage(state) : null, history: publicHistory(this.meta('history'), state), editionStage: this.meta('editionStage'), storage: { bytes: this.sql.databaseSize, historicalCeilingBytes: 750000000, codec: 'MFZ1+legacy-json' }, scheduler: { enabled: true, mechanism: 'durable-object-alarm', intervalSeconds: 1800, ...scheduler }, writeBudget: this.meta('writeBudget', {}), costLimits: { dailyWrites: WRITE_BUDGET, dailyOperations: DAILY_OPERATIONS } };
  }
  async ensureAlarm(delay = 1800000) {
    if (this.meta('status', {}).ready && await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + delay);
  }
  async wakeOwnerLookup() {
    const alarm=await this.ctx.storage.getAlarm(),next=Date.now()+1000;
    if(alarm===null||alarm>next)await this.ctx.storage.setAlarm(next);
  }
  async alarm() {
    if (this.busy) { await this.ctx.storage.setAlarm(Date.now() + 60000); return; }
    this.busy = true;
    try {
      let updated = false;
      try { updated = Boolean((await this.sync()).updated); }
      catch { console.warn('Portal INPI indisponível; atualização continua sinalizada e lote histórico preservado.'); }
      // A prepared edition can advance without downloading the portal again.
      // historyStep still enforces its UTC budget, leases and storage ceilings.
      if (!updated) await this.historyStep();
      try { reviewWatches(this); }
      catch { console.warn('Revisão de vigências adiada para o próximo alarme.'); }
      await advanceReport(this);
      const stage = this.meta('editionStage');
      if (!stage || stage.status === 'paused-budget' || stage.status === 'paused-storage' || this.meta('history',{}).status==='paused-user') { if(!await advanceLookup(this))await refreshProfile(this); }
    }
    catch { console.warn('Sincronização INPI adiada; última edição completa preservada.'); }
    finally {
      this.busy = false;
      const plan = this.meta('history'), stage = this.meta('editionStage'), regular = Date.now() + 1800000;
      const activeStage = stage && stage.status !== 'paused-storage' && !(stage.kind === 'history' && plan?.status === 'paused-user');
      const historyNext = activeStage ? Math.min(regular, Math.max(Date.now() + STAGE_INTERVAL_MS, Date.parse(stage.nextRunAt || '') || regular)) : plan?.status === 'running' || plan?.status === 'waiting-retry' ? Math.min(regular, Math.max(Date.now() + HISTORY_INTERVAL_MS, Date.parse(plan.nextRunAt || '') || regular)) : regular;
      // Evita tentar limpar um relatório vencido a cada segundo sem saldo de gravações.
      const budget=this.meta('writeBudget',{});
      const paused=budget.day===new Date().toISOString().slice(0,10)&&budget.rows>=WRITE_BUDGET-8;
      const next = Math.min(historyNext, paused?regular:Math.max(Date.now()+1000,nextReportAt(this)||regular), Math.max(Date.now()+1000,Date.parse(nextLookupAt(this)||'')||regular));
      await this.ctx.storage.setAlarm(next);
      this.mutate(() => { this.setMeta('scheduler', { ...this.meta('scheduler', {}), lastAlarmAt: new Date().toISOString(), nextAlarmAt: new Date(next).toISOString() }); return {}; });
    }
  }
  recoveryBookmark() { return this.ctx.storage.getCurrentBookmark(); }
  async historyCommand(request, url) {
    if (url.pathname === '/history/status' && request.method === 'GET') return json({ history: publicHistory(this.meta('history'), this.meta('status')), storageBytes: this.sql.databaseSize, writeBudget: this.meta('writeBudget', {}) });
    if (url.pathname === '/history/recovery' && request.method === 'GET') return json({ recoveryBookmark: this.meta('history', {}).recoveryBookmark || null });
    if (request.method !== 'POST' || !['/history/start', '/history/pause', '/history/resume'].includes(url.pathname)) throw new RequestError('Rota não encontrada.', 404);
    if (this.busy) throw new RequestError('Atualização em andamento.', 409);
    this.busy = true;
    try {
      const state = this.meta('status');
      if (!state?.ready) throw new RequestError('Catálogo ainda não preparado.', 409);
      const { value } = await readBody(request);
      let plan = this.meta('history');
      if (url.pathname === '/history/start') {
        let range;
        try { range = coverage(state, value.from === undefined ? undefined : Number(value.from), value.to === undefined ? undefined : Number(value.to)); }
        catch { throw new RequestError('Intervalo histórico inválido.'); }
        if (range.to > Number(state.lastRpi) || range.to - range.from > 520) throw new RequestError('Carga histórica fora do intervalo permitido.');
        if (plan && (plan.from !== range.from || plan.to !== range.to) && !['completed', 'paused-user'].includes(plan.status)) throw new RequestError('Outra carga histórica está em andamento.', 409);
        if (plan?.from === range.from && plan?.to === range.to) return json({ history: publicHistory(plan, state) });
        const bookmark = range.missing.length ? await this.recoveryBookmark() : null;
        plan = { from: range.from, to: range.to, planned: range.missing.length, initialImported: range.imported, status: range.missing.length ? 'running' : 'completed', recoveryBookmark: bookmark, startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), nextRunAt: new Date(Date.now() + 1000).toISOString(), lastError: '', failures: 0 };
      } else {
        if (!plan) throw new RequestError('Nenhuma carga histórica configurada.', 409);
        const resuming = url.pathname.endsWith('/resume');
        plan = { ...plan, status: resuming ? 'running' : 'paused-user', ...(resuming ? { failures: 0 } : {}), updatedAt: new Date().toISOString(), nextRunAt: new Date(Date.now() + 1000).toISOString() };
      }
      this.mutate(() => { this.setMeta('history', plan); const stage = this.meta('editionStage'); if (stage?.kind === 'history' && plan.status === 'running') this.setMeta('editionStage', { ...stage, status: 'running', nextRunAt: plan.nextRunAt }); return {}; });
      if (plan.status === 'running') await this.ctx.storage.setAlarm(Date.now() + 1000);
      return json({ history: publicHistory(plan, state), recoveryBookmark: plan.recoveryBookmark }, 202);
    } finally { this.busy = false; }
  }
  queueEdition(edition, options) { return queueEdition(this, edition, options); }
  advanceStage() { return advanceEditionStage(this); }
  async historyStep() {
    if (this.meta('editionStage')) return this.advanceStage();
    const plan = this.meta('history');
    if (!plan || ['completed', 'paused-user', 'paused-storage'].includes(plan.status)) return { processed: false };
    if (Date.parse(plan.nextRunAt || '') > Date.now()) return { processed: false };
    const range = coverage(this.meta('status'), plan.from, plan.to);
    const save = (update, options) => this.mutate(() => { this.setMeta('history', { ...plan, ...update, updatedAt: new Date().toISOString() }); return {}; }, options);
    if (!range.missing.length) { save({ status: 'completed', completedAt: new Date().toISOString(), lastError: '' }); return { processed: false }; }
    if (plan.inFlightRows) {
      // Uma interrupção não devolve uma reserva cujo consumo ficou incerto.
      const message = 'Tentativa interrompida; orçamento reservado mantido por segurança.';
      save({ inFlightRows: 0, status: 'waiting-retry', lastError: message, lastFailure: { at: new Date().toISOString(), rpi: plan.attemptedRpi, code: 'interrupted', message, reservedRows: plan.inFlightRows }, nextRunAt: new Date(Date.now() + 600000).toISOString() });
      return { processed: false };
    }
    const quota = this.meta('writeBudget', {}), rows = quota.day === new Date().toISOString().slice(0, 10) ? quota.rows : 0;
    const admission = historyAdmission({ rows, lastRows: plan.lastRowsWritten || 0, requiredRows: plan.requiredReservationRows || 0, storageBytes: this.sql.databaseSize });
    if (!admission.allowed) {
      save({ status: admission.reason, nextRunAt: admission.reason === 'paused-budget' ? new Date(tomorrowUtc()).toISOString() : null, pauseReason: admission.reason === 'paused-budget' ? 'Reserva diária preservada para o site e as RPIs novas.' : 'Margem de armazenamento gratuito preservada.', estimatedNextRows: admission.estimate });
      return { processed: false, paused: admission.reason };
    }
    const next = range.missing.at(-1);
    save({ inFlightRows: admission.estimate, attemptedRpi: String(next), lastAttemptAt: new Date().toISOString(), nextRunAt: new Date(Date.now() + 600000).toISOString() }, { reserve: admission.estimate });
    let applying = false;
    try {
      const edition = await downloadEdition(next);
      applying = true;
      if (edition.records.length > 500) return this.queueEdition(edition, { historical: true, budgetCredit: admission.estimate });
      const result = this.applyEdition(edition, { historical: true, budgetCredit: admission.estimate });
      const remaining = coverage(this.meta('status'), plan.from, plan.to).missing.length;
      save({ status: remaining ? 'running' : 'completed', inFlightRows: 0, requiredReservationRows: 0, lastImportedRpi: String(next), lastRowsWritten: result.rowsWritten || 0, lastAddedProcesses: result.added || 0, nextRunAt: remaining ? new Date(Date.now() + HISTORY_INTERVAL_MS).toISOString() : null, lastError: '', failures: 0, pauseReason: '', ...(remaining ? {} : { completedAt: new Date().toISOString() }) });
      return { processed: true, ...result };
    } catch (error) {
      const budget = error instanceof RequestError && error.status === 429;
      const storage = error instanceof RequestError && error.status === 507;
      const failures = (plan.failures || 0) + 1;
      const message = clean(error.message).slice(0, 240), reportedRows = error.reportedRows || 0;
      const retainedRows = applying && !budget ? Math.max(admission.estimate, reportedRows) : 0;
      const requiredRows = error.code === 'edition-write-limit' ? Math.ceil(Math.max(reportedRows, admission.estimate) * 1.5) : plan.requiredReservationRows || 0;
      save({ status: storage ? 'paused-storage' : budget ? 'paused-budget' : 'waiting-retry', inFlightRows: 0, failures, requiredReservationRows: requiredRows,
        lastError: budget ? plan.lastError || '' : message,
        lastFailure: { at: new Date().toISOString(), rpi: String(next), code: error.code || (budget ? 'budget' : storage ? 'storage' : 'edition-error'), message, reservedRows: admission.estimate, retainedRows, reportedRows, rowLimit: error.rowLimit || null },
        nextRunAt: storage ? null : new Date(budget ? tomorrowUtc() : Date.now() + Math.min(21600000, 600000 * 2 ** Math.min(failures - 1, 5))).toISOString()
      }, { budgetCredit: !applying || budget ? admission.estimate : 0, reserve: Math.max(0, retainedRows - admission.estimate) });
      return { processed: false, failed: !budget };
    }
  }
  async bootstrap(request, url) {
    if (!['/bootstrap/begin', '/bootstrap/part', '/bootstrap/seal'].includes(url.pathname)) throw new RequestError('Rota não encontrada.', 404);
    if (this.meta('status', {}).ready) throw new RequestError('Catálogo já publicado; bootstrap encerrado.', 409);
    const { value, raw } = await readBody(request);
    if (url.pathname === '/bootstrap/begin') {
      const existing = this.meta('bootstrap');
      if (!/^[a-f0-9]{64}$/.test(value.generation || '') || !Array.isArray(value.parts) || !value.parts.length || value.parts.length > 1000 || value.parts.some(p => !/^[a-f0-9]{64}$/.test(p.sha256 || '')) || !(value.status?.totalProcesses > 0) || !Array.isArray(value.status.editions)) throw new RequestError('Manifesto inválido.');
      if (existing && existing.generation !== value.generation) throw new RequestError('Outra importação está em andamento.', 409);
      return existing ? { nextPart: existing.nextPart } : this.mutate(() => { this.setMeta('bootstrap', { ...value, nextPart: 0 }); return { nextPart: 0 }; });
    }
    const manifest = this.meta('bootstrap');
    if (!manifest || url.searchParams.get('generation') !== manifest.generation) throw new RequestError('Geração da importação inválida.', 409);
    if (url.pathname === '/bootstrap/part') {
      const part = Number(url.searchParams.get('part'));
      if (!Number.isInteger(part) || part < 0 || part >= manifest.parts.length) throw new RequestError('Parte inválida.');
      if (createHash('sha256').update(raw).digest('hex') !== manifest.parts[part].sha256) throw new RequestError('Checksum da parte inválido.');
      if (part < manifest.nextPart) return { nextPart: manifest.nextPart, replayed: true };
      if (part !== manifest.nextPart) throw new RequestError('Importação fora de ordem.', 409);
      if (!Array.isArray(value.groups) || value.groups.length > 100) throw new RequestError('Parte inválida.');
      return this.mutate(() => {
        for (const group of value.groups) {
          if (this.packFor(group.prefix) || this.sql.exec('SELECT 1 FROM packs WHERE prefix>=? AND prefix<? LIMIT 1', group.prefix, group.prefix + ':').toArray().length) throw new RequestError('Blocos sobrepostos.');
          this.putPack(group.prefix, group.records);
        }
        this.setMeta('bootstrap', { ...manifest, nextPart: part + 1 }); return { nextPart: part + 1 };
      });
    }
    if (manifest.nextPart !== manifest.parts.length) throw new RequestError('Importação incompleta.', 409);
    const actual = this.sql.exec('SELECT SUM(count) AS total,COUNT(*) AS packs FROM packs').toArray()[0];
    if (actual.total !== manifest.status.totalProcesses || actual.packs !== manifest.packs) throw new RequestError('Contagens da importação não conferem.', 409);
    const result = this.mutate(() => { this.setMeta('status', { ...manifest.status, ready: true, generation: manifest.generation }); return { ok: true, totalProcesses: actual.total, packs: actual.packs }; });
    await this.ensureAlarm(60000);
    return result;
  }
  search(url) {
    if (url.searchParams.has('cnpj')) return searchOwner(this, url);
    const query = clean(url.searchParams.get('q') || url.searchParams.get('brand')).slice(0, 120), requested = classes(url.searchParams.get('classes'));
    const number = digits(url.searchParams.get('number') || (/^\D*\d{6,}\D*$/.test(query) ? query : '')).slice(0, 20);
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 30));
    if (!query && !number) throw new RequestError('Informe a marca ou número do processo.');
    const found = new Map();
    if (number) {
      const ancestor = this.packFor(number);
      const rows = ancestor ? [ancestor] : this.sql.exec('SELECT payload FROM packs WHERE prefix>=? AND prefix<? ORDER BY prefix LIMIT 200', number, number + ':').toArray();
      for (const pack of rows) { for (const r of decodePack(pack.payload)) if (r.number.startsWith(number) && found.size < limit) found.set(r.number, r); if (found.size >= limit) break; }
    }
    const terms = query.split(/\s+/).map(s => s.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(s => s.length >= 2).slice(0, 6), phon = phonetic(query);
    if (terms.length) {
      this.chargeOperation('textSearch');
      const expressions = [...terms, ...(phon ? [phon.slice(0, 5)] : [])].map(t => `"${t}"*`).join(' OR ');
      const ids = this.sql.exec('SELECT rowid FROM pack_fts WHERE pack_fts MATCH ? ORDER BY rowid', expressions).toArray();
      let textCount = 0, phonCount = 0;
      for (const { rowid } of ids) {
        const pack = this.sql.exec('SELECT payload FROM packs WHERE id=?', rowid).toArray()[0];
        for (const r of decodePack(pack.payload)) {
          const textMatch = textCount < limit * 3 && tokens(r).some(t => terms.some(q => t.startsWith(q)));
          const phonMatch = phonCount < limit * 2 && phon && (r.phonetic === phon || r.phonetic?.startsWith(phon.slice(0, 5)));
          if (textMatch) textCount++; if (phonMatch) phonCount++;
          if (textMatch || phonMatch) found.set(r.number, r);
        }
        if (textCount >= limit * 3 && (!phon || phonCount >= limit * 2)) break;
      }
    }
    if (number && !found.has(number)) {
      const row = this.sql.exec('SELECT * FROM process_profiles WHERE number=?', number).toArray()[0];
      if (row) found.set(number, { number, ...JSON.parse(row.payload), classes: JSON.parse(row.payload).classes });
    }
    const results = [...found.values()].filter(r => !requested.length || compatible(requested, r.classes)).map(r => {
      const row = this.sql.exec('SELECT * FROM process_profiles WHERE number=?', r.number).toArray()[0];
      const scored = searchRecord(r, query, requested);
      return row ? { ...scored, ...profileResult(this, row), similarity: scored.similarity, risk: scored.risk } : scored;
    }).sort(rank).slice(0, limit);
    return { query, classes: requested, number, lastRpi: this.meta('status').lastRpi, total: results.length, results };
  }
  analyze(body) {
    if (!Array.isArray(body.processes) || body.processes.length > 5000) throw new RequestError('Informe até 5000 processos.');
    const state = this.meta('status'), edition = state.editions.find(e => e.rpi === String(body.rpi || state.lastRpi));
    if (!edition) throw new RequestError('Edição não importada.', 404);
    this.chargeOperation('portfolio');
    const tracked = new Map(body.processes.map(p => [digits(p.number), p]).filter(([n]) => n));
    const brands = body.processes.filter(p => clean(p.brand)).map(p => ({ ...p, brand: clean(p.brand).slice(0, 160) }));
    const movements = [], matched = new Set(), collisions = [];
    for (const [number, p] of tracked) for (const d of this.record(number)?.history || []) {
      if (d.rpi !== edition.rpi) continue;
      matched.add(number); const rule = dispatchRule(d.dispatch_name);
      movements.push({ rpi: edition.rpi, publicationDate: edition.publication_date, processNumber: number, brand: p.brand || 'Marca nao informada', client: p.client || '', classes: p.classes || '', owner: p.owner || '', previousAction: p.nextAction || '', dispatchCode: d.dispatch_code, dispatchName: d.dispatch_name, complementaryText: d.complementary_text, severity: rule.severity, status: rule.status || p.status || '', flowStage: rule.flowStage || p.flowStage || '', nextAction: rule.nextAction, legalDeadline: rule.legal ? addDays(edition.publication_date, rule.legal) : '', internalDeadline: rule.internal ? addDays(edition.publication_date, rule.internal) : '' });
    }
    if (brands.length) {
      // Mesma triagem da origem Python: todos os candidatos da edição,
      // inclusive colidências aproximadas que não têm um prefixo em comum.
      for (const pack of this.sql.exec('SELECT payload FROM packs WHERE last_rpis IS NULL OR EXISTS(SELECT 1 FROM json_each(packs.last_rpis) WHERE value=?)', edition.rpi)) for (const r of decodePack(pack.payload)) {
        if (r.last_rpi !== edition.rpi || !r.brand || tracked.has(r.number)) continue;
        for (const p of brands) {
          const result = collision(p.brand, p.classes, r.brand, r.classes);
          if (result.risk !== 'Baixo' && result.similarity >= .65) collisions.push({ targetProcessId: p.id || '', targetBrand: p.brand, targetClasses: classes(p.classes), candidateNumber: r.number, candidateBrand: r.brand, candidateClasses: classes(r.classes), candidateHolders: r.holders, dispatchCode: r.last_dispatch_code, dispatchName: r.last_dispatch_name, ...result });
        }
        if (collisions.length > 200) { collisions.sort(rank); collisions.length = 50; }
      }
    }
    collisions.sort(rank);
    const selected = collisions.slice(0, 50), summary = `Triagem automática da RPI ${edition.rpi} (${edition.publication_date}): ${movements.length} despacho(s) na carteira e ${selected.length} possível(is) colidência(s) na edição. Confira os despachos e prazos no PDF oficial e no pePI antes de protocolar.`;
    return { rpi: edition.rpi, publicationDate: edition.publication_date, sourceSha256: edition.source_sha256, totalProcesses: edition.total_processes, trackedProcesses: tracked.size, matchedProcesses: matched.size, movements, collisions: selected, aiAnalysis: { summary, model: 'deterministic', fallback: true } };
  }
  applyEdition(edition, { historical = false, budgetCredit = 0 } = {}) {
    const state = this.meta('status'), existing = state.editions.find(e => e.rpi === edition.rpi);
    if (existing) return { updated: false, rpi: edition.rpi };
    const routes = new Map(this.sql.exec('SELECT prefix,id FROM packs').toArray().map(p => [p.prefix, p.id])), branches = new Set();
    for (const key of routes.keys()) for (let i = 1; i <= key.length; i++) branches.add(key.slice(0, i));
    const changed = new Map();
    for (const rec of edition.records) {
      let key;
      for (let i = 1; i <= rec.number.length; i++) if (routes.has(rec.number.slice(0, i))) { key = rec.number.slice(0, i); break; }
      if (!key) { let length = Math.min(3, rec.number.length); while (length < rec.number.length && branches.has(rec.number.slice(0, length))) length++; key = rec.number.slice(0, length); }
      if (!changed.has(key)) changed.set(key, []);
      changed.get(key).push(rec);
    }
    const usage = this.meta('writeBudget', {});
    const used = Math.max(0, (usage.day === new Date().toISOString().slice(0, 10) ? usage.rows : 0) - budgetCredit);
    const reservation = historical ? Math.max(10000, budgetCredit) : 10000;
    if (used + reservation + (historical ? 32 : 0) > (historical ? 45000 : WRITE_BUDGET)) throw new RequestError('Atualização adiada para preservar a franquia gratuita compartilhada.', 429);
    return this.mutate(() => {
      const alerts=!historical&&Number(edition.rpi)>Number(state.lastRpi)?watchBatch(this,edition):null;
      let added = 0, updatedPacks = 0;
      // Um bloco por vez limita memória; todos são confirmados na mesma
      // transação, junto com o marcador da edição, ou nenhum é alterado.
      for (const [prefix, incoming] of changed) {
        const pack = routes.has(prefix) ? decodePack(this.sql.exec('SELECT payload FROM packs WHERE id=?', routes.get(prefix)).toArray()[0].payload) : [];
        const byNumber = new Map(pack.map(r => [r.number, r]));
        for (const rec of incoming) {
          const record = mergeProcess(byNumber.get(rec.number) || {}, rec, edition);
          alerts?.accept(rec,record);
          if (!byNumber.has(rec.number)) added++;
          byNumber.set(rec.number, record);
        }
        const groups = splitPack([...byNumber.values()], prefix);
        if (!groups.some(g => g.prefix === prefix)) this.deletePack(prefix);
        for (const group of groups) this.putPack(group.prefix, group.records);
        updatedPacks += groups.length;
      }
      const meta = { rpi: edition.rpi, publication_date: edition.publicationDate, imported_at: new Date().toISOString(), source_sha256: edition.sha256, total_processes: edition.records.length, source_name: `RM${edition.rpi}.xml` };
      const advances = Number(edition.rpi) > Number(state.lastRpi || 0);
      this.setMeta('status', { ...state, lastRpi: advances ? edition.rpi : state.lastRpi, lastPublicationDate: advances ? edition.publicationDate : state.lastPublicationDate, lastSyncedAt: meta.imported_at, totalProcesses: state.totalProcesses + added, editionsCount: state.editionsCount + 1, editions: [meta, ...state.editions].sort((a, b) => Number(b.rpi) - Number(a.rpi)) });
      if (historical) this.setMeta('history', { ...this.meta('history', {}), inFlightRows: 0 });
      alerts?.publish();
      return { updated: true, rpi: edition.rpi, added, updatedPacks };
    }, { budgetCredit, maxRows: historical ? reservation : Infinity, storageCeiling: 900000000 });
  }
  async sync() {
    // Mesmo em pausa diária, consultar o portal mantém o estado do monitor atual.
    // Outra edição só pode ser aplicada depois da confirmação do lote existente.
    const stage = this.meta('editionStage');
    const scheduler = this.meta('scheduler', {}), now = Date.now();
    if (scheduler.lastSuccessAt && now - Date.parse(scheduler.lastSuccessAt) < 25 * 60000) return { updated: false, throttled: true, ...this.health() };
    try {
      const latest = await latestEdition(), previous = Number(this.meta('status').lastRpi);
      if (latest < previous || latest - previous > 52) throw new RequestError('Sequência da RPI inválida; índice preservado.', 502);
      const imported = [];
      // Uma edição por execução mantém o uso limitado e retoma sem saltos.
      if (!stage && latest > previous) { const edition = await downloadEdition(previous + 1); imported.push(edition.records.length > 500 ? this.queueEdition(edition) : this.applyEdition(edition)); }
      this.mutate(() => { this.setMeta('scheduler', { lastCheckAt: new Date().toISOString(), lastSuccessAt: new Date().toISOString(), lastError: '', pendingEditions: Math.max(0, latest - Number(this.meta('status').lastRpi)) }); return {}; });
      return { updated: Boolean(imported.length), imported, ...this.health() };
    } catch (error) {
      this.mutate(() => { this.setMeta('scheduler', { ...scheduler, lastCheckAt: new Date().toISOString(), lastError: 'Falha na sincronização em nuvem; última edição completa preservada.' }); return {}; });
      throw error;
    }
  }
  async fetch(request) {
    if (!authorized(request, this.env)) return json({ error: 'Autenticação do serviço obrigatória.' }, 401);
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/bootstrap/')) {
        if (request.method !== 'POST') throw new RequestError('Método não permitido.', 405);
        if (this.busy) throw new RequestError('Atualização em andamento.', 409);
        this.busy = true; try { return json(await this.bootstrap(request, url)); } finally { this.busy = false; }
      }
      const health = this.health();
      if (['/ready', '/health'].includes(url.pathname) && request.method === 'GET') { await this.ensureAlarm(); return json(health, health.ok ? 200 : 503); }
      if (!health.ok) throw new RequestError('Catálogo em preparação.', 503);
      if (url.pathname.startsWith('/history/')) return await this.historyCommand(request, url);
      if (url.pathname === '/search' && request.method === 'GET') return json(this.search(url));
      if(url.pathname==='/watches'&&request.method==='POST'){
        const {value}=await readBody(request);
        const result=watchRequest(this,value);
        if(value.action==='create'||value.action==='resume')await this.ensureAlarm();
        return json(result);
      }
      if(url.pathname==='/owners/lookup'&&request.method==='POST'){
        const {value}=await readBody(request);
        enqueueLookup(this,value.cnpj);await this.wakeOwnerLookup();
        const query=new URL('https://private.invalid/search');for(const key of['cnpj','after','limit'])if(value[key])query.searchParams.set(key,String(value[key]));
        return json(searchOwner(this,query));
      }
      if(url.pathname==='/owners/report'&&request.method==='POST'){
        const {value}=await readBody(request);
        try{
          const report=reportRequest(this,value);
          if(report.availableUntil){
            const expiry=Date.parse(report.availableUntil),alarm=await this.ctx.storage.getAlarm();
            if(alarm===null||alarm>expiry)await this.ctx.storage.setAlarm(expiry);
          }
          return json(report,report.pending?202:report.error?422:200);
        }finally{if(value.action==='generate')await this.wakeOwnerLookup();}
      }
      if(url.pathname==='/owners/compare'&&request.method==='POST'){
        if(this.busy)throw new RequestError('Atualização em andamento; tente novamente em instantes.',409);
        this.busy=true;
        try{
          const {value}=await readBody(request);
          this.chargeOperation('comparison');
          return json(await compareCompanies(this,value));
        }
        finally{this.busy=false;if(nextLookupAt(this))await this.wakeOwnerLookup();}
      }
      if (url.pathname === '/profiles/import' && request.method === 'POST') {
        if (this.busy) throw new RequestError('Atualização em andamento.', 409);
        this.busy = true;
        try { return json(await importProfiles(this, (await readBody(request)).value)); }
        finally { this.busy = false; }
      }
      if (/^\/process\/\d{1,20}$/.test(url.pathname) && request.method === 'GET') {
        const record = this.record(url.pathname.split('/').at(-1)); if (!record) throw new RequestError('Processo não encontrado no índice.', 404);
        const { history, ...fields } = record; return json({ ...fields, classesList: classes(record.classes), dispatches: [...history].sort((a, b) => b.publication_date.localeCompare(a.publication_date) || Number(b.rpi) - Number(a.rpi)) });
      }
      if (url.pathname === '/portfolio/analyze' && request.method === 'POST') return json(this.analyze((await readBody(request)).value));
      if (url.pathname === '/rpi/sync' && request.method === 'POST') {
        await this.ensureAlarm();
        if (this.busy) throw new RequestError('Atualização em andamento.', 409);
        this.busy = true; try { return json(await this.sync()); } finally { this.busy = false; }
      }
      throw new RequestError('Rota não encontrada.', 404);
    } catch (error) { return json({ error: error instanceof RequestError ? error.message : 'Falha temporária no índice INPI.' }, error instanceof RequestError ? error.status : 503); }
  }
}

export default {
  fetch(request, env) {
    if (!authorized(request, env)) return json({ error: 'Autenticação do serviço obrigatória.' }, 401);
    return env.CATALOG.getByName('catalog-v1').fetch(request);
  }
};
