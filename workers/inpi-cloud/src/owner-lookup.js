import { randomUUID } from 'node:crypto';
import { normalizeCnpj } from '../../../public/cnpj.js';
import { INPI_CONTROLLER, officialRequest, parseOwners, parseProcessList, parseOfficialProfile } from './official.js';
import { RequestError } from './errors.js';
import { tomorrowUtc } from './history.js';

const iso = n => new Date(n).toISOString(), DAY = 86400000;
export function lookupSchema(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS owner_queries(document TEXT PRIMARY KEY,state TEXT NOT NULL,payload TEXT NOT NULL,next_run_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS owner_query_due ON owner_queries(next_run_at,document);
    CREATE TABLE IF NOT EXISTS owner_process_links(document TEXT NOT NULL,number TEXT NOT NULL,owner TEXT NOT NULL,query_id TEXT NOT NULL,checked_at TEXT NOT NULL,PRIMARY KEY(document,number));`);
}
export function budget(c) {
  const day = iso(Date.now()).slice(0,10), old = c.meta('ownerLookupBudget', {});
  return old.day === day ? old : { day, requests: 0, queries: 0 };
}
export function writable(c) {
  const w = c.meta('writeBudget', {});
  return (w.day === iso(Date.now()).slice(0,10) ? w.rows : 0) + 96 < 45000 && c.sql.databaseSize < 750000000;
}
export function lookupJob(c, document) {
  const row = c.sql.exec('SELECT payload FROM owner_queries WHERE document=?', document).toArray()[0];
  return row ? JSON.parse(row.payload) : null;
}
function save(c, job) {
  c.write('INSERT INTO owner_queries(document,state,payload,next_run_at) VALUES(?,?,?,?) ON CONFLICT(document) DO UPDATE SET state=excluded.state,payload=excluded.payload,next_run_at=excluded.next_run_at', job.document, job.status, JSON.stringify(job), job.nextRunAt);
}
export function lookupStatus(c, document) {
  const job = lookupJob(c, document);
  return job ? { status: job.status, discovered: job.saved || 0, sourceReported: job.expected || 0, source: 'INPI - pePI', checkedAt: job.checkedAt || null, nextRunAt: job.nextRunAt, lastError: job.lastError || '', queryCompleted: job.status === 'completed', scope: 'exact-cnpj-public-trademark-search', macRequired: false }
    : { status: 'not-requested', queryCompleted: false, macRequired: false };
}
export function enqueueLookup(c, value) {
  const document = normalizeCnpj(value);
  if (!document) throw new RequestError('Informe um CNPJ válido.');
  const old = lookupJob(c, document);
  if (old && (old.status !== 'completed' || Date.parse(old.nextRunAt) > Date.now())) return old;
  const q = budget(c);
  if (q.queries >= 20) throw new RequestError('Limite gratuito de novas consultas do dia atingido. Tente após a renovação UTC.', 429);
  if (!old && c.sql.exec('SELECT COUNT(*) n FROM owner_queries').toArray()[0].n >= 1000) throw new RequestError('Capacidade conservadora de consultas atingida; revisão necessária.', 429);
  const job = { document, id: randomUUID(), status: 'queued', phase: 'guest', saved: 0, expected: 0, aliases: [], ownerIndex: 0, pending: [], pageNext: '', cookies: {}, startedAt: iso(Date.now()), nextRunAt: iso(Date.now()+1000), failures: 0, previousCompletedAt: old?.checkedAt || null };
  c.mutate(()=>{save(c,job);c.setMeta('ownerLookupBudget',{...q,queries:q.queries+1});return{};},{maxRows:12});
  return job;
}
export function nextLookupAt(c) {
  return c.sql.exec('SELECT next_run_at FROM owner_queries ORDER BY next_run_at LIMIT 1').toArray()[0]?.next_run_at;
}
export async function advanceLookup(c, fetchImpl = fetch) {
  const row = c.sql.exec('SELECT payload FROM owner_queries WHERE next_run_at<=? ORDER BY next_run_at,document LIMIT 1',iso(Date.now())).toArray()[0];
  if (!row) return false;
  let job = JSON.parse(row.payload);
  if (job.status === 'completed') {
    if(budget(c).queries>=20){c.mutate(()=>{save(c,{...job,nextRunAt:iso(tomorrowUtc()),lastError:'Atualização aguarda a renovação do limite gratuito de consultas.'});return{};},{maxRows:8});return true;}
    job = enqueueLookup(c,job.document); return true;
  }
  if (!writable(c) || budget(c).requests >= 500) {
    if (job.status !== 'paused-budget' || Date.parse(job.nextRunAt) <= Date.now()) c.mutate(()=>{save(c,{...job,status:'paused-budget',nextRunAt:iso(tomorrowUtc()),lastError:'Consulta pausada para preservar as franquias gratuitas; retomada em nuvem após a renovação.'});return{};},{maxRows:8});
    return true;
  }
  const q = budget(c);
  c.mutate(()=>{c.setMeta('ownerLookupBudget',{...q,requests:q.requests+1});save(c,{...job,status:'running',nextRunAt:iso(Date.now()+60000)});return{};},{maxRows:12});
  try {
    job.status='running';job.lastError='';job.nextRunAt=iso(Date.now()+1000);
    if (job.phase==='guest') {
      await officialRequest(job,'/pePI/servlet/LoginController?action=login',undefined,fetchImpl);
      job.phase='owners';
    } else if(job.phase==='owners') {
      const response=await officialRequest(job,INPI_CONTROLLER,{cpf_cgc_numINPI:job.document,nomeTitular:'',registerPerPage:'20',Action:'searchNome',precisao:'aproximacao',tipoPesquisa:'BY_CNPJ_NOME'},fetchImpl);
      job.aliases=parseOwners(response.html).owners;
      if(job.aliases.length>100)throw new Error('Número de denominações acima do limite seguro.');
      job.ownerIndex=0;job.phase=job.aliases.length?'list':'finish';
    } else if(job.phase==='list') {
      const response=await officialRequest(job,job.pageNext||job.aliases[job.ownerIndex].url,undefined,fetchImpl);
      const list=parseProcessList(response.html);
      job.expected=Math.max(job.expected,list.total);job.pending=list.records.filter(input=>c.sql.exec('SELECT query_id FROM owner_process_links WHERE document=? AND number=?',job.document,input.number).toArray()[0]?.query_id!==job.id);job.pageNext=list.next;job.phase='details';
      if(!job.pending.length){if(job.pageNext)job.phase='list';else if(++job.ownerIndex<job.aliases.length)job.phase='list';else job.phase='finish';}
    } else if(job.phase==='details') {
      const input=job.pending[0];
      if(input){
        const seen=c.sql.exec('SELECT query_id FROM owner_process_links WHERE document=? AND number=?',job.document,input.number).toArray()[0];
        if(seen?.query_id!==job.id){
          const response=await officialRequest(job,input.url,undefined,fetchImpl),profile=parseOfficialProfile(response.html,input);
          const next={...job,pending:job.pending.slice(1),saved:job.saved+1,recoveryBookmark:job.recoveryBookmark||await c.recoveryBookmark()};
          if(!next.pending.length){if(next.pageNext)next.phase='list';else if(++next.ownerIndex<next.aliases.length)next.phase='list';else next.phase='finish';}
          const payload={...profile,ownershipEvidence:[{url:'https://busca.inpi.gov.br/pePI/jsp/marcas/Pesquisa_titular.jsp',note:'Processo retornado pela consulta pública oficial ao CNPJ exato.'}],ownershipCheckedAt:iso(Date.now()),lookupOwnerAliases:job.aliases.map(a=>a.name)};
          c.mutate(()=>{
            c.write('INSERT INTO process_profiles(number,document,owner,payload,next_check_at,last_error) VALUES(?,?,?,?,?,?) ON CONFLICT(number) DO UPDATE SET payload=excluded.payload,next_check_at=excluded.next_check_at,last_error=excluded.last_error',profile.number,job.document,input.holders,JSON.stringify(payload),'2100-01-01T00:00:00.000Z','');
            c.write('INSERT INTO owner_process_links(document,number,owner,query_id,checked_at) VALUES(?,?,?,?,?) ON CONFLICT(document,number) DO UPDATE SET owner=excluded.owner,query_id=excluded.query_id,checked_at=excluded.checked_at',job.document,profile.number,input.holders,job.id,iso(Date.now()));
            save(c,next);return{};
          },{maxRows:24,storageCeiling:750000000});
          return true;
        }
        job.pending.shift();
      }
      if(!job.pending.length){if(job.pageNext)job.phase='list';else if(++job.ownerIndex<job.aliases.length)job.phase='list';else job.phase='finish';}
    } else if(job.phase==='finish') {
      if(job.saved<job.expected)throw new Error('A consulta oficial não materializou todos os processos informados.');
      job={...job,status:'completed',phase:'complete',checkedAt:iso(Date.now()),nextRunAt:iso(Date.now()+DAY),cookies:{},pending:[],aliases:[]};
    }
    job.failures=0;
    c.mutate(()=>{save(c,job);return{};},{maxRows:8});
  } catch {
    const failures=(job.failures||0)+1;
    // Sessões anônimas podem expirar. Recomeça o fluxo público; não contorna
    // login, CAPTCHA, bloqueio ou limitação de acesso da fonte.
    const next={...job,status:'waiting-retry',failures,nextRunAt:iso(Date.now()+Math.min(21600000,60000*2**Math.min(failures-1,8))),lastError:'O INPI não confirmou a consulta agora. Dados anteriores preservados; nova tentativa em nuvem.'};
    if(failures>=2){next.phase='guest';next.cookies={};next.aliases=[];next.pending=[];next.pageNext='';next.ownerIndex=0;}
    c.mutate(()=>{save(c,next);return{};},{maxRows:8});
  }
  return true;
}
