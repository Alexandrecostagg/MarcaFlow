import {Buffer} from 'node:buffer';
import {officialRequest,officialUrl,INPI_CONTROLLER,INPI_ORIGIN} from './official.js';
import {stage} from '../../../public/comparison-content.js';
import {budget,writable} from './owner-lookup.js';

const cache=new Map();
const MAX_IMAGE=256000, MAX_TOTAL=900000;

function code(p){
  if(!p.source?.officialConfirmed||!/mista|figurativa/i.test(p.presentation))return '';
  try{
    const u=new URL(officialUrl(p.source.url)),id=u.searchParams.get('CodPedido');
    return u.pathname===INPI_CONTROLLER && u.searchParams.get('Action')==='detail' && /^\d{1,12}$/.test(id)?id:'';
  }catch{return '';}
}
async function jpeg(id,session,fetchImpl){
  const cookie=Object.entries(session.cookies||{}).map(([k,v])=>k+'='+v).join('; ');
  const res=await fetchImpl(INPI_ORIGIN+'/pePI/servlet/LogoMarcasServletController?Action=image&codProcesso='+id,
    {headers:{cookie},redirect:'manual',signal:AbortSignal.timeout(4000)});
  if(!res.ok||!/^image\/jpe?g(?:;|$)/i.test(res.headers.get('content-type')||'')||Number(res.headers.get('content-length'))>MAX_IMAGE){
    await res.body?.cancel();return null;
  }
  const reader=res.body.getReader(),chunks=[];let size=0;
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      size+=value.length;if(size>MAX_IMAGE)return null;
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const data=Buffer.concat(chunks);
  // Alguns arquivos históricos têm bytes extras depois do marcador final do JPEG.
  const end=data.lastIndexOf(Buffer.from([0xff,0xd9]));
  if(end<14||data.readUInt16BE(0)!==0xffd8)return null;
  return data.subarray(0,end+2).toString('base64');
}
export async function reportImages(c,report,fetchImpl=fetch){
  const candidates=new Map();
  const records=[...report.companies.flatMap(x=>x.selected),...report.citedProcesses.map(x=>x.process).filter(Boolean)];
  for(const p of records.sort((a,b)=>Number(stage(b)==='Em vigor')-Number(stage(a)==='Em vigor'))){
    const id=code(p);if(id)candidates.set(p.number,id);
  }
  report.images={};
  const todo=[];let size=0;
  function include(number,data){
    if(data && size+data.length<=MAX_TOTAL){report.images[number]=data;size+=data.length;}
  }
  for(const [number,id] of [...candidates].slice(0,10)){
    const old=cache.get(id);
    if(old&&old.until>Date.now())include(number,old.data);
    else todo.push({number,id});
  }
  const q=budget(c);
  const work=todo.slice(0,Math.max(0,500-q.requests-1));
  if(work.length&&writable(c)){
    c.mutate(()=>{c.setMeta('ownerLookupBudget',{...q,requests:q.requests+1+work.length});return{};},{maxRows:5});
    const session={};
    try{
      await officialRequest(session,'/pePI/servlet/LoginController?action=login',undefined,fetchImpl);
      for(let i=0;i<work.length;i+=3){
        const batch=work.slice(i,i+3);
        const results=await Promise.allSettled(batch.map(x=>jpeg(x.id,session,fetchImpl)));
        results.forEach((r,j)=>{
          const {number,id}=batch[j],data=r.status==='fulfilled'?r.value:null;
          if(cache.size>=18)cache.delete(cache.keys().next().value);
          cache.set(id,{until:Date.now()+(data?3600000:120000),data});
          include(number,data);
        });
      }
    }catch{ /* O relatório continua legível durante falhas da fonte. */ }
  }
  if(Object.keys(report.images).length<candidates.size)report.limitations.push('Imagens incorporadas: '+Object.keys(report.images).length+' de '+candidates.size+'. Até 10 artes por relatório, conforme tamanho, fonte e franquia.');
}
