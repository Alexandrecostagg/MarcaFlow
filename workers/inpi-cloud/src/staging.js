import { watchBatch } from './watches.js';
import { Buffer } from 'node:buffer';
import { RequestError } from './errors.js';
import { phonetic, splitPack, indexTerms } from './domain.js';
import { encodePack, decodePack } from './packs.js';
import { coverage, tomorrowUtc } from './history.js';

export const STAGE_INTERVAL_MS = 1000;
const version = state => `${state.generation}:${state.lastRpi}:${state.editionsCount}`;
const iso = n => new Date(n).toISOString();
function available(c, rows, limit, credit = 0) {
  const q = c.meta('writeBudget', {}), used = Math.max(0, (q.day === iso(Date.now()).slice(0, 10) ? q.rows : 0) - credit);
  return used + rows + 32 <= limit;
}
export function mergeProcess(old, rec, edition) {
  const dispatch = rec.dispatches.at(-1) || {}, newer = Number(edition.rpi) >= Number(old.last_rpi || 0);
  const field = (name, incoming) => newer ? incoming || old[name] || '' : old[name] || incoming || '';
  const brand = field('brand', rec.brand);
  const result = { ...old, number: rec.number, brand, brand_norm: brand.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, ''), phonetic: phonetic(brand), presentation: field('presentation', rec.presentation), classes: field('classes', rec.classes.join(', ')), holders: field('holders', rec.holders.join('; ')), attorney: field('attorney', rec.attorney), last_rpi: newer ? edition.rpi : old.last_rpi, last_publication_date: newer ? edition.publicationDate : old.last_publication_date, last_dispatch_code: newer ? dispatch.code || '' : old.last_dispatch_code, last_dispatch_name: newer ? dispatch.name || '' : old.last_dispatch_name, complementary_text: newer ? dispatch.complementaryText || '' : old.complementary_text, updated_at: iso(Date.now()), history: [...(old.history || []), ...rec.dispatches.map(d => ({ rpi: edition.rpi, publication_date: edition.publicationDate, dispatch_code: d.code, dispatch_name: d.name, complementary_text: d.complementaryText }))] };
  for (const [key, incoming] of [['filing_date', rec.filingDate], ['registration_date', rec.registrationDate], ['expiry_date', rec.expiryDate]]) result[key] = field(key, incoming);
  result.history = [...new Map(result.history.map(h => [JSON.stringify(h), h])).values()]; return result;
}
function save(c, job, fields = {}, options) {
  return c.mutate(() => {
    c.setMeta('editionStage', job);
    if (job.kind === 'history') c.setMeta('history', { ...c.meta('history'), status: job.status, nextRunAt: job.nextRunAt, stage: { rpi: job.rpi, phase: job.phase, prepared: job.cursor, total: job.total }, ...fields });
    return {};
  }, options);
}
function pause(c, job, reason) {
  const next = { ...job, status: reason, nextRunAt: reason === 'paused-budget' ? iso(tomorrowUtc()) : null };
  save(c, next, { pauseReason: reason === 'paused-budget' ? 'Reserva diária preservada durante preparação ou confirmação da edição.' : 'Margem gratuita de armazenamento preservada.' });
  return { processed: false, paused: reason };
}
function reserve(c, job, rows) {
  if (!available(c, rows, job.limit)) return false;
  save(c, { ...job, inFlightRows: rows, nextRunAt: iso(Date.now() + 600000) }, {}, { reserve: rows }); return true;
}
function failure(c, job, error, reserved) {
  const reported = error.reportedRows || 0, retained = Math.max(reserved, reported);
  const message = String(error.message).slice(0, 240), failures = (job.failures || 0) + 1;
  const next = { ...job, inFlightRows: 0, failures, status: error.status === 507 ? 'paused-storage' : 'waiting-retry',
    nextRunAt: error.status === 507 ? null : iso(Date.now() + Math.min(21600000, 600000 * 2 ** Math.min(failures - 1, 5))),
    commitReservation: error.code === 'edition-write-limit' ? Math.ceil(retained * 1.5) : job.commitReservation };
  save(c, next, { lastError: message, failures, lastFailure: { at: iso(Date.now()), rpi: job.rpi, phase: job.phase, code: error.code || 'staged-edition', message, reservedRows: reserved, retainedRows: retained, reportedRows: reported } }, { reserve: retained - reserved });
  if (job.kind === 'forward') c.mutate(() => { c.setMeta('scheduler', { ...c.meta('scheduler', {}), lastError: 'Atualização em lotes adiada; última edição completa preservada.' }); return {}; });
  return { processed: false, failed: true };
}
export function queueEdition(c, edition, { historical = false, budgetCredit = 0 } = {}) {
  if (c.meta('editionStage')) throw new RequestError('Outra edição está em preparação.', 409);
  const state = c.meta('status');
  if (state.editions.some(e => e.rpi === edition.rpi)) return { updated: false, rpi: edition.rpi };
  const routes = new Map(c.sql.exec('SELECT prefix,id FROM packs').toArray().map(p => [p.prefix, p.id])), branches = new Set();
  for (const p of routes.keys()) for (let i = 1; i <= p.length; i++) branches.add(p.slice(0, i));
  const incoming = new Map();
  for (const rec of edition.records) {
    let prefix;
    for (let i = 1; i <= rec.number.length; i++) if (routes.has(rec.number.slice(0, i))) { prefix = rec.number.slice(0, i); break; }
    if (!prefix) { let n = Math.min(3, rec.number.length); while (n < rec.number.length && branches.has(rec.number.slice(0, n))) n++; prefix = rec.number.slice(0, n); }
    if (!incoming.has(prefix)) incoming.set(prefix, []); incoming.get(prefix).push(rec);
  }
  const rows = [...incoming].flatMap(([prefix, records]) => (routes.has(prefix) ? [{ prefix, records }] : splitPack(records, prefix)).map(g => ({ prefix: g.prefix, oldId: routes.get(g.prefix) ?? null, payload: encodePack(g.records) })));
  const limit = historical ? 45000 : 60000, needed = rows.length + 8;
  if (!available(c, needed, limit, budgetCredit)) throw new RequestError('Preparação aguarda a renovação da franquia.', 429);
  const plan = c.meta('history', {}), job = { rpi: edition.rpi, publicationDate: edition.publicationDate, sha256: edition.sha256, records: edition.records.length,
    kind: historical ? 'history' : 'forward', baseVersion: version(state), total: rows.length, cursor: 0, added: 0, batchSize: 16,
    phase: 'prepare', status: 'running', limit, inFlightRows: 0, failures: 0,
    commitReservation: Math.max(10000, Math.ceil((plan.lastCoreRowsWritten || plan.lastRowsWritten || 0) * 1.5)) + rows.length + 8,
    nextRunAt: iso(Date.now() + STAGE_INTERVAL_MS) };
  return c.mutate(() => {
    if (c.sql.exec('SELECT COUNT(*) n FROM edition_stage').toArray()[0].n) throw new RequestError('Preparação anterior ainda presente.', 409);
    rows.forEach((r, i) => c.write('INSERT INTO edition_stage(id,prefix,old_id,input) VALUES(?,?,?,?)', i + 1, r.prefix, r.oldId, r.payload));
    c.setMeta('editionStage', job);
    if (historical) c.setMeta('history', { ...plan, inFlightRows: 0, status: 'running', stage: { rpi: job.rpi, phase: 'prepare', prepared: 0, total: job.total }, nextRunAt: job.nextRunAt });
    return { staged: true, rpi: edition.rpi, groups: rows.length };
  }, { budgetCredit, maxRows: needed, storageCeiling: 900000000 });
}
export async function advanceEditionStage(c) {
  const job = c.meta('editionStage'); if (!job) return { processed: false };
  if (job.kind === 'history' && c.meta('history', {}).status === 'paused-user') return { processed: false };
  if (job.status === 'paused-storage' || Date.parse(job.nextRunAt || '') > Date.now()) return { processed: false };
  if (job.inFlightRows) {
    const message = 'Lote interrompido; reserva incerta mantida e próximo lote reduzido.';
    save(c, { ...job, inFlightRows: 0, batchSize: Math.max(1, Math.floor(job.batchSize / 2)), status: 'waiting-retry', nextRunAt: iso(Date.now() + 60000) }, { lastError: message, lastFailure: { at: iso(Date.now()), rpi: job.rpi, code: 'interrupted-stage', message, reservedRows: job.inFlightRows } });
    return { processed: false };
  }
  if (version(c.meta('status')) !== job.baseVersion) {
    if (!reserve(c, job, job.total + 8)) return pause(c, job, 'paused-budget');
    return c.mutate(() => { c.write('DELETE FROM edition_stage'); c.setMeta('editionStage', null); if(job.kind==='forward'&&c.meta('watchDraft'))c.setMeta('watchDraft',null); if (job.kind === 'history') c.setMeta('history', { ...c.meta('history'), stage: null, status: 'running', nextRunAt: iso(Date.now() + 60000) }); return { discarded: true }; }, { budgetCredit: job.total + 8, maxRows: job.total + 8 });
  }
  if (c.sql.databaseSize >= 900000000) return pause(c, job, 'paused-storage');
  if (job.phase === 'prepare') {
    const batch = c.sql.exec('SELECT * FROM edition_stage WHERE id>? ORDER BY id LIMIT ?', job.cursor, job.batchSize).toArray();
    const reserved = batch.length + 8; if (!reserve(c, job, reserved)) return pause(c, job, 'paused-budget');
    try {
      const alerts=job.kind==='forward'?watchBatch(c,job,true):null;
      let added = 0;
      const outputs = batch.map(row => {
        const old = row.old_id === null ? [] : decodePack(c.sql.exec('SELECT payload FROM packs WHERE id=?', row.old_id).toArray()[0].payload);
        const records = new Map(old.map(r => [r.number, r]));
        for (const rec of decodePack(row.input)) {
          if (!records.has(rec.number)) added++;
          const merged=mergeProcess(records.get(rec.number) || {}, rec, job);
          alerts?.accept(rec,merged);
          records.set(rec.number,merged);
        }
        const groups = splitPack([...records.values()], row.prefix).map(g => {
          const terms = indexTerms(g.records), oldTerms = g.prefix === row.prefix && row.old_id !== null ? c.sql.exec('SELECT terms FROM pack_fts WHERE rowid=?', row.old_id).toArray()[0]?.terms : null;
          return { prefix: g.prefix, count: g.records.length, payload: Buffer.from(encodePack(g.records)).toString('base64'), lastRpis: JSON.stringify([...new Set(g.records.map(r => r.last_rpi))]), terms, sameTerms: terms === oldTerms };
        });
        return { id: row.id, output: encodePack([{ removePrefix: row.old_id !== null && !groups.some(g => g.prefix === row.prefix) ? row.prefix : null, groups }]) };
      });
      const cursor = batch.at(-1)?.id || job.cursor, next = { ...job, cursor, added: job.added + added, inFlightRows: 0, phase: cursor === job.total ? 'commit' : 'prepare', status: 'running', nextRunAt: iso(Date.now() + STAGE_INTERVAL_MS) };
      return c.mutate(() => { alerts?.save(); for (const row of outputs) c.write('UPDATE edition_stage SET input=NULL,output=? WHERE id=?', row.output, row.id); c.setMeta('editionStage', next); if (job.kind === 'history') c.setMeta('history', { ...c.meta('history'), stage: { rpi: job.rpi, phase: next.phase, prepared: cursor, total: job.total }, status: 'running', nextRunAt: next.nextRunAt }); return { prepared: outputs.length, cursor }; }, { budgetCredit: reserved, maxRows: reserved, storageCeiling: 900000000 });
    } catch (error) { return failure(c, job, error, reserved); }
  }
  const reserved = job.commitReservation; if (!reserve(c, job, reserved)) return pause(c, job, 'paused-budget');
  try {
    return c.mutate(() => {
      for (const row of c.sql.exec('SELECT output FROM edition_stage ORDER BY id')) {
        if (!row.output) throw new Error('Preparação incompleta; edição preservada.');
        const prepared = decodePack(row.output)[0]; if (prepared.removePrefix) c.deletePack(prepared.removePrefix);
        for (const g of prepared.groups) {
          const previous = c.sql.exec('SELECT id FROM packs WHERE prefix=?', g.prefix).toArray()[0];
          if (previous && !g.sameTerms) c.write('DELETE FROM pack_fts WHERE rowid=?', previous.id);
          const payload = Uint8Array.from(Buffer.from(g.payload, 'base64')).buffer;
          const id = c.write('INSERT INTO packs(prefix,count,payload,last_rpis) VALUES(?,?,?,?) ON CONFLICT(prefix) DO UPDATE SET count=excluded.count,payload=excluded.payload,last_rpis=excluded.last_rpis RETURNING id', g.prefix, g.count, payload, g.lastRpis)[0].id;
          if (!g.sameTerms) c.write('INSERT INTO pack_fts(rowid,terms) VALUES(?,?)', id, g.terms);
        }
      }
      const coreRows = c.written, state = c.meta('status'), importedAt = iso(Date.now()), advances = Number(job.rpi) > Number(state.lastRpi);
      const edition = { rpi: job.rpi, publication_date: job.publicationDate, imported_at: importedAt, source_sha256: job.sha256, total_processes: job.records, source_name: `RM${job.rpi}.xml` };
      const next = { ...state, totalProcesses: state.totalProcesses + job.added, lastRpi: advances ? job.rpi : state.lastRpi, lastPublicationDate: advances ? job.publicationDate : state.lastPublicationDate, lastSyncedAt: importedAt, editionsCount: state.editionsCount + 1, editions: [edition, ...state.editions].sort((a, b) => Number(b.rpi) - Number(a.rpi)) };
      c.write('DELETE FROM edition_stage'); c.setMeta('status', next); c.setMeta('editionStage', null);
      if (job.kind === 'history') { const plan = c.meta('history'), remaining = coverage(next, plan.from, plan.to).missing.length; c.setMeta('history', { ...plan, stage: null, inFlightRows: 0, failures: 0, requiredReservationRows: 0, lastError: '', pauseReason: '', lastImportedRpi: job.rpi, lastCoreRowsWritten: coreRows, lastRowsWritten: coreRows + job.total + 4, lastAddedProcesses: job.added, status: remaining ? 'running' : 'completed', nextRunAt: remaining ? iso(Date.now() + 60000) : null, ...(remaining ? {} : { completedAt: importedAt }) }); }
      else {
        if(advances)watchBatch(c,job,true).publish();
        const scheduler=c.meta('scheduler',{});
        c.setMeta('scheduler', { ...scheduler, pendingEditions:Math.max(0,(scheduler.pendingEditions||0)-1),lastSuccessAt: importedAt, lastError: '' });
      }
      return { processed: true, rpi: job.rpi, added: job.added, coreRowsWritten: coreRows };
    }, { budgetCredit: reserved, maxRows: reserved, storageCeiling: 900000000 });
  } catch (error) { return failure(c, job, error, reserved); }
}
