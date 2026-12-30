import {Buffer} from 'node:buffer';
import {deflateSync,inflateSync} from 'node:zlib';
import {comparisonDocuments,comparisonError} from '../../../public/cnpj.js';
import {lookupStatus,enqueueLookup,writable} from './owner-lookup.js';
import {RequestError} from './errors.js';
import {compareCompanies} from './comparison.js';
import {reportImages} from './report-images.js';
import {renderPdf} from './report-pdf.js';

async function pdfFor(report){
  try{return await renderPdf(report);}
  catch(error){
    if(!(error instanceof RangeError))throw error;
    // Preserva o inventário completo no HTML quando o PDF precisa ser abreviado.
    const note='PDF resumido por extensão. Abra o HTML para o inventário e as aproximações detalhadas.';
    report.limitations.unshift(note);
    const compact={...report,matches:report.matches.slice(0,15),administrativeLinks:report.administrativeLinks.slice(0,15),transfers:report.transfers.slice(0,15),
      companies:report.companies.map(c=>({...c,selected:c.selected.slice(0,4),results:c.results,compact:true}))};
    return renderPdf(compact);
  }
}

const DAY=86400000, AFTER_OPEN=15*60000;
export function reportSchema(sql){
  sql.exec('CREATE TABLE IF NOT EXISTS comparison_jobs(uid TEXT PRIMARY KEY, input TEXT NOT NULL, due INTEGER NOT NULL, expires INTEGER NOT NULL, output BLOB); CREATE INDEX IF NOT EXISTS comparison_due ON comparison_jobs(due);');
}
const status=(c,docs)=>docs.map(d=>lookupStatus(c,d));
const first=(c,sql,...args)=>c.sql.exec(sql,...args).toArray()[0];
export function nextReportAt(c){
  return first(c,'SELECT due FROM comparison_jobs ORDER BY due LIMIT 1')?.due;
}
export function reportRequest(c,input){
  const {uid,action}=input;
  if(typeof uid!=='string'||!uid||uid.length>128)throw new RequestError('Conta obrigatória.',401);
  const now=Date.now();
  const previous=first(c,'SELECT input,expires,output IS NOT NULL ready FROM comparison_jobs WHERE uid=? AND expires>?',uid,now);
  if(action==='latest'){
    if(!previous)throw new RequestError('Não há relatório recente nesta conta.',404);
    if(!previous.ready)return {pending:true,progress:status(c,JSON.parse(previous.input).documents)};
    const row=first(c,'SELECT output FROM comparison_jobs WHERE uid=?',uid);
    const report=JSON.parse(inflateSync(new Uint8Array(row.output)).toString('utf8'));
    // A primeira leitura reduz o prazo. Reabrir ou recarregar nunca o estende.
    let expires=previous.expires;
    if(expires>now+AFTER_OPEN){
      const earlier=now+AFTER_OPEN;
      try{
        c.mutate(()=>{
          c.write('UPDATE comparison_jobs SET expires=?,due=? WHERE uid=? AND expires=? AND output IS NOT NULL',earlier,earlier,uid,previous.expires);
          return {};
        },{maxRows:8});
        expires=earlier;
      }catch(error){
        // O teto diário não deve impedir o acesso ao resultado já pronto.
        if(error.status!==429)throw error;
      }
    }
    return {...report,availableUntil:new Date(expires).toISOString()};
  }
  const documents=comparisonDocuments(input.documents);
  if(action!=='generate'||!documents)throw new RequestError(comparisonError);
  const request=JSON.stringify({documents,focus:String(input.focus||'').slice(0,120),context:String(input.context||'').slice(0,2000)});
  if(previous&&!previous.ready){
    if(previous.input===request)return {pending:true,progress:status(c,documents)};
    throw new RequestError('Já existe um relatório em preparo. Consulte o último relatório desta conta.',409);
  }
  const used=c.meta('reportBudget',{}),day=new Date(now).toISOString().slice(0,10);
  const count=used.day===day?used.count:0;
  if(count>=20||!writable(c))throw new RequestError('Franquia de relatórios atingida. Tente após a renovação diária.',429);
  for(const d of documents)enqueueLookup(c,d);
  c.mutate(()=>{
    c.write('INSERT OR REPLACE INTO comparison_jobs(uid,input,due,expires) VALUES(?,?,?,?)',uid,request,now+1000,now+DAY);
    c.setMeta('reportBudget',{day,count:count+1});return {};
  },{maxRows:16,storageCeiling:750000000});
  return {pending:true,progress:status(c,documents)};
}

// A fila é independente do navegador. O pedido e o PDF nunca passam por URL pública.
export async function advanceReport(c){
  const now=Date.now();
  const job=first(c,'SELECT uid,input,expires FROM comparison_jobs WHERE due<=? ORDER BY due LIMIT 1',now);
  if(!job)return false;
  if(job.expires<=now){
    c.mutate(()=>{c.write('DELETE FROM comparison_jobs WHERE uid=?',job.uid);return {};},{maxRows:8});
    return true;
  }
  const input=JSON.parse(job.input),progress=status(c,input.documents);
  if(progress.some(s=>!s.queryCompleted)&&now<job.expires-DAY+900000&&writable(c)){
    c.mutate(()=>{c.write('UPDATE comparison_jobs SET due=? WHERE uid=?',now+20000,job.uid);return {};},{maxRows:8});
    return false;
  }
  let output;
  try{
    const report=await compareCompanies(c,input,false);
    // Reutiliza as publicações já obtidas. Limita o volume extra nas carteiras grandes.
    const count=report.companies.reduce((n,c)=>n+c.selected.length,0);
    const limit=Math.max(5,Math.min(100,Math.floor(300/Math.max(1,count))));
    for(const company of report.companies){
      const selected=new Set(company.selected);
      for(const p of company.results){
        p.publicationCount=p.timeline.length;
        p.timeline=p.timeline.slice(0,selected.has(p)?limit:5).map(h=>({...h,complementary_text:(h.complementary_text||'').slice(0,600)}));
      }
    }
    await reportImages(c,report);
    let pdf;
    try{pdf=await pdfFor(report);}
    catch{
      report.images={};
      report.limitations.push('Não foi possível incorporar as imagens no PDF. Confira as artes nas fichas oficiais.');
      pdf=await pdfFor(report);
    }
    report.pdf=Buffer.from(pdf).toString('base64');
    const raw=JSON.stringify(report);
    if(raw.length>8000000)throw new RangeError();
    output=deflateSync(raw,{level:1});
    if(output.length>1750000)throw new RangeError();
  }catch(error){
    const message=error instanceof RangeError?'Relatório muito extenso. Informe uma marca ou reduza o grupo.':'Falha ao montar o relatório. Gere novamente em instantes.';
    output=deflateSync(JSON.stringify({error:message}));
  }
  const expires=Date.now()+DAY;
  c.mutate(()=>{c.write("UPDATE comparison_jobs SET input='',output=?,due=?,expires=? WHERE uid=? AND expires=? AND output IS NULL",output,expires,expires,job.uid,job.expires);return {};},{maxRows:10,storageCeiling:750000000});
  return true;
}
