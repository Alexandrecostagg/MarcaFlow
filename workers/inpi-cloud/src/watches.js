import { randomUUID, createHash } from 'node:crypto';
import { clean, normalize, phonetic, compatible, classes } from './domain.js';
import { RequestError } from './errors.js';
import { writable } from './owner-lookup.js';

const DAY=86400000, KEEP=60, PER_EDITION=16;
const nowDay=()=>new Date(Date.now()-3*3600000).toISOString().slice(0,10);
const first=(c,q,...args)=>c.sql.exec(q,...args).toArray()[0];
const clip=(value,n)=>clean(value).slice(0,n);
export function watchSchema(sql){
  sql.exec(`CREATE TABLE IF NOT EXISTS rpi_watches (
    id TEXT PRIMARY KEY, uid TEXT NOT NULL, rule TEXT NOT NULL, after_rpi INTEGER NOT NULL,
    paused INTEGER NOT NULL, inbox TEXT NOT NULL, due TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS watches_owner ON rpi_watches(uid);
  CREATE INDEX IF NOT EXISTS watches_due ON rpi_watches(due);`);
}

function parseRule(input){
  const brand=typeof input.brand==='string'?clean(input.brand):'';
  const numbers=input.numbers??[],nice=input.classes??[];
  if(!Array.isArray(numbers)||numbers.length>20||numbers.some(n=>typeof n!=='string'||!/^\d{9}$/.test(n)))
    throw new RequestError('Informe até 20 processos de nove dígitos.');
  if(!Array.isArray(nice)||nice.length>45||nice.some(n=>typeof n!=='string'||!/^([1-9]|[1-3]\d|4[0-5])$/.test(n)))
    throw new RequestError('Use classes de Nice de 1 a 45.');
  if((!brand&&!numbers.length)||brand.length>100||(brand&&normalize(brand).length<3))
    throw new RequestError('Informe uma marca de 3 a 100 caracteres ou um número de processo.');
  return {brand,numbers:[...new Set(numbers)].sort(),classes:[...new Set(nice)].sort((a,b)=>a-b)};
}

const nextDate=box=>Object.values(box.expiries).map(e=>e.next).sort()[0]||'9999-12-31';
function storeInbox(c,id,box){
  const due=nextDate(box);
  c.write('UPDATE rpi_watches SET inbox=?,due=? WHERE id=?',JSON.stringify(box),due,id);
}
function add(box,alert){
  if(box.events.some(e=>e.key===alert.key))return;
  box.events.unshift({...alert,read:false});
  if(box.events.length>KEEP){box.events.pop();box.dropped++;}
}
const milestones=[365,180,90,30,7,0];
function checkDates(box,today){
  for(const [number,item] of Object.entries(box.expiries)){
    if(item.next>today)continue;
    const days=Math.round((Date.parse(item.date)-Date.parse(today))/DAY);
    const threshold=milestones.filter(d=>days<=d).at(-1);
    if(threshold!==undefined){
      add(box,{key:'v-'+number+'-'+item.date+'-'+threshold,kind:'expiry',number,brand:item.brand,date:today,
        title:threshold?'Vigência a conferir em até '+threshold+' dias':'Data de vigência alcançada',
        expiry:item.date,priority:threshold<=30?'Alta':'Atenção'});
    }
    const next=milestones.find(d=>d<days);
    item.next=next===undefined?'9999-12-31':new Date(Date.parse(item.date)-next*DAY).toISOString().slice(0,10);
  }
}

// Somente fichas oficiais já armazenadas. A referência inicial nunca conta como publicação nova.
function baseline(c,rule,today){
  const box={events:[],expiries:{},history:[],dropped:0};
  for(const number of rule.numbers){
    const row=first(c,'SELECT payload FROM process_profiles WHERE number=?',number);
    if(!row)continue;
    const p=JSON.parse(row.payload);
    if(p.source?.kind!=='official-register')continue;
    const brand=clip(p.brand,100);
    const h=p.history?.[0];
    if(h)box.history.push({number,brand,date:h.publication_date,rpi:h.rpi,title:clip(h.dispatch_name,140)});
    if(/em vigor/i.test(p.status)&&p.expiryDate>=today&&Number.isFinite(Date.parse(p.expiryDate)))
      box.expiries[number]={date:p.expiryDate,brand,next:today,asOf:p.source.checkedAt?.slice(0,10)||today};
  }
  checkDates(box,today);
  return box;
}

export function reviewWatches(c,today=nowDay()){
  const rows=c.sql.exec('SELECT id,inbox FROM rpi_watches WHERE due<=? AND paused=0 ORDER BY due LIMIT 5',today).toArray();
  if(!rows.length||!writable(c))return;
  c.mutate(()=>{
    for(const row of rows){
      const box=JSON.parse(row.inbox);
      for(const [number,item] of Object.entries(box.expiries)){
        if(item.next>today)continue;
        // A ficha atualizada por outro fluxo pode já trazer prorrogação ou extinção.
        const row=first(c,'SELECT payload FROM process_profiles WHERE number=?',number);
        if(!row)continue;
        const p=JSON.parse(row.payload);
        const date=p.source?.checkedAt?.slice(0,10);
        if(p.source?.kind!=='official-register'||!date||date<=item.asOf)continue;
        if(/extint|cancelad/i.test(p.status))delete box.expiries[number];
        else if(/em vigor/i.test(p.status)&&p.expiryDate&&Number.isFinite(Date.parse(p.expiryDate))){
          item.date=p.expiryDate;item.asOf=date;
        }
      }
      checkDates(box,today);
      storeInbox(c,row.id,box);
    }
    return {};
  },{maxRows:32,storageCeiling:750000000});
}

function list(c,uid){
  const state=c.meta('status'),s=c.meta('scheduler',{}),stage=c.meta('editionStage');
  const watches=c.sql.exec('SELECT * FROM rpi_watches WHERE uid=? ORDER BY rowid DESC',uid).toArray().map(row=>{
    const {events,history,expiries,dropped}=JSON.parse(row.inbox);
    return {id:row.id,...JSON.parse(row.rule),paused:!!row.paused,afterRpi:row.after_rpi,events,history,expiries,dropped};
  });
  return {watches,lastRpi:state.lastRpi,publicationDate:state.lastPublicationDate,lastCheck:s.lastSuccessAt||null,
    nextCheck:s.nextAlarmAt||null,pending:stage?.kind==='forward'?stage.rpi:null,
    delayed:!!s.lastError||!s.lastSuccessAt||Date.now()-Date.parse(s.lastSuccessAt)>7200000||!!s.pendingEditions,
    unread:watches.reduce((n,w)=>n+w.events.filter(e=>!e.read).length,0),macRequired:false,aiUsed:false};
}

export function watchRequest(c,input){
  const {uid,action,id}=input;
  if(typeof uid!=='string'||!uid||uid.length>128)throw new RequestError('Conta obrigatória.',401);
  if(action==='list')return list(c,uid);
  if(action==='count')return {unread:list(c,uid).unread};
  const stage=c.meta('editionStage');
  const after=Number(stage?.kind==='forward' ? stage.rpi : c.meta('status').lastRpi);
  let change;
  if(action==='create'){
    const rule=parseRule(input);
    const existing=c.sql.exec('SELECT rule FROM rpi_watches WHERE uid=?',uid).toArray();
    if(existing.some(r=>{
      const prev=JSON.parse(r.rule);
      return normalize(prev.brand)===normalize(rule.brand)&&prev.numbers.join()===rule.numbers.join()&&prev.classes.join()===rule.classes.join();
    }))return {...list(c,uid),duplicate:true};
    if(existing.length>=8||first(c,'SELECT count(*) n FROM rpi_watches').n>=32)
      throw new RequestError('Limite de monitoramentos atingido. Remova um acompanhamento sem uso.',429);
    change=()=>{
      const box=baseline(c,rule,nowDay());
      const due=nextDate(box);
      c.write('INSERT INTO rpi_watches VALUES(?,?,?,?,0,?,?)',randomUUID(),uid,JSON.stringify(rule),after,JSON.stringify(box),due);
    };
  }else{
    const row=typeof id==='string'&&first(c,'SELECT * FROM rpi_watches WHERE id=? AND uid=?',id,uid);
    if(!row)throw new RequestError('Monitoramento não encontrado.',404);
    if(action==='remove')change=()=>c.write('DELETE FROM rpi_watches WHERE uid=? AND id=?',uid,id);
    else if(action==='pause'||action==='resume'){
      const pause=action==='pause';
      if(pause===!!row.paused)return list(c,uid);
      change=()=>c.write('UPDATE rpi_watches SET paused=?,after_rpi=? WHERE id=?',Number(pause),pause?row.after_rpi:after,id);
    }else if(action==='read'||action==='unread'){
      const box=JSON.parse(row.inbox),event=box.events.find(e=>e.key===input.key);
      if(!event)throw new RequestError('Alerta não encontrado.',404);
      if(event.read===(action==='read'))return list(c,uid);
      event.read=action==='read';
      change=()=>storeInbox(c,id,box);
    }else throw new RequestError('Ação desconhecida.');
  }
  if(!writable(c)&&!['remove','pause'].includes(action))throw new RequestError('Aguarde a renovação da franquia gratuita.',429);
  c.mutate(()=>{change();return {};},{maxRows:10,storageCeiling:['remove','pause'].includes(action)?0:750000000});
  return list(c,uid);
}

// Uma edição em preparação só é visível no mesmo commit que publica o catálogo.
export function watchBatch(c,edition,staged=false){
  const rpi=String(edition.rpi);
  const rules=c.sql.exec('SELECT id,rule FROM rpi_watches WHERE paused=0 AND after_rpi<?',Number(rpi)).toArray().map(row=>{
    const r=JSON.parse(row.rule);
    return {id:row.id,tracked:new Set(r.numbers),name:normalize(r.brand),sound:phonetic(r.brand),nice:r.classes};
  });
  const previous=staged?c.meta('watchDraft'):null;
  const buckets=previous?.rpi===rpi?previous.buckets:{};
  let changed=false;
  function accept(rec,merged){
    if(!rules.length)return;
    const name=merged.brand_norm,sound=merged.phonetic;
    const dispatches=rec.dispatches.length?rec.dispatches:[{}];
    for(const d of dispatches){
      // Um processo citado como anterioridade não é a marca do pedido publicado.
      const refs=[];
      for(const m of (d.complementaryText||'').matchAll(/\b(?:processo|registro)\s*(?:n[º°.o]*\s*)?(\d{9})\b(?:\s*\(([^)]{1,120})\))?/gi)){
        if(m[1]!==rec.number)refs.push({number:m[1],name:normalize(m[2])});
      }
      let key;
      for(const w of rules){
        const tracked=w.tracked.has(rec.number);
        const exact=w.name&&name===w.name;
        const contains=w.name&&name.includes(w.name);
        const sounds=w.sound.length>=4&&w.sound===sound;
        const cited=refs.filter(r=>w.tracked.has(r.number)||(w.name&&r.name.includes(w.name)));
        if(!tracked&&!contains&&!sounds&&!cited.length)continue;
        const bucket=buckets[w.id]??={events:[],dropped:0,dates:{}};
        changed=true;
        const brand=clip(merged.brand,100);
        if(tracked){
          if(rec.expiryDate)bucket.dates[rec.number]={date:rec.expiryDate,brand,next:nowDay()};
          if(rec.dispatches.some(x=>/extinção de registro|cancelamento do registro|caducidade do registro declarada/i.test(x.name)))bucket.dates[rec.number]=null;
        }
        const nice=classes(merged.classes).map(n=>String(Number(n))).filter(n=>Number(n)>=1&&Number(n)<=45).slice(0,45);
        const related=compatible(w.nice,nice);
        const code=clip(d.code,32),title=clip(d.name,120)||'Publicação na RPI';
        key??=createHash('sha256').update(JSON.stringify([rpi,rec.number,d.code,d.name,d.complementaryText])).digest('hex');
        if(bucket.events.some(e=>e.key===key))continue;
        const kind=tracked?'movement':cited.length?'citation':/publicação de pedido/i.test(title)?'application':'similar';
        const event={key,kind,brand,number:rec.number,classes:nice,rpi,date:edition.publicationDate,code,title,
          reason:tracked?'Processo monitorado':cited.length?'Citação no despacho':exact?'Mesmo nome':contains?'Nome contido na marca':'Semelhança fonética',
          references:[...new Set(cited.map(r=>r.number))].slice(0,6),
          priority:tracked||cited.length||related?'Alta':'Atenção',related,holder:clip(merged.holders,110)};
        if(bucket.events.length>=PER_EDITION){
          bucket.dropped++;
          const i=bucket.events.findIndex(e=>['similar','application'].includes(e.kind)&&(tracked||cited.length||related&&!e.related));
          if(i<0)continue;
          bucket.events.splice(i,1);
        }
        bucket.events.push(event);
      }
    }
  }
  return {accept,save(){
    if(changed)c.setMeta('watchDraft',{rpi,buckets});
  },publish(){
    for(const w of rules){
      const bucket=buckets[w.id];
      if(!bucket)continue;
      const box=JSON.parse(first(c,'SELECT inbox FROM rpi_watches WHERE id=?',w.id).inbox);
      for(const event of bucket.events)add(box,event);
      box.dropped+=bucket.dropped;
      for(const [n,date] of Object.entries(bucket.dates)){
        if(!date)delete box.expiries[n];
        else if(date.date!==box.expiries[n]?.date)box.expiries[n]={...date,asOf:edition.publicationDate};
      }
      checkDates(box,nowDay());
      storeInbox(c,w.id,box);
    }
    if(previous)c.setMeta('watchDraft',null);
  }};
}
