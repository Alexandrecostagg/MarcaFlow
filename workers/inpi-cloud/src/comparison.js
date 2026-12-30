import { comparisonDocuments, comparisonError } from '../../../public/cnpj.js';
import { investigate } from './investigation.js';
import { stage } from '../../../public/comparison-content.js';
import { clean, normalize, phonetic, compatible } from './domain.js';
import { searchOwner } from './profiles.js';
import { officialRequest, INPI_CONTROLLER, parseProcessList, parseOfficialProfile } from './official.js';
import { RequestError } from './errors.js';
import { enqueueLookup } from './owner-lookup.js';

export const LEGAL_SOURCES=[
  {name:'Lei 9.279/1996, arts. 124 XIX, 129 e 133',url:'https://www.planalto.gov.br/ccivil_03/leis/l9279.htm'},
  {name:'Manual de Marcas do INPI • item 5.11',url:'https://manualdemarcas.inpi.gov.br/projects/manual/wiki/5%C2%B711_An%C3%A1lise_do_requisito_da_disponibilidade_do_sinal_marc%C3%A1rio'},
  {name:'RPI - publicações oficiais',url:'https://revistas.inpi.gov.br/rpi/'}
];
function company(c,document){
  let after='',results=[],snapshot;
  do{const u=new URL('https://private.invalid/search');u.searchParams.set('cnpj',document);u.searchParams.set('limit','30');if(after)u.searchParams.set('after',after);snapshot=searchOwner(c,u);results.push(...snapshot.results);after=snapshot.nextCursor;}while(after&&results.length<120);
  const statusCounts={};for(const p of results)statusCounts[p.status]=(statusCounts[p.status]||0)+1;
  return{document,results,statusCounts,lookup:snapshot.lookup,truncated:Boolean(after),sourceQueryCompleted:snapshot.lookup?.queryCompleted===true&&!after};
}
function aliasMatch(name, key, sound) {
  if (!key || name.includes(key)) return true;
  return sound.length >= 4 && phonetic(name) === sound;
}
function descriptor(p) {
  return { p, name: normalize(p.brand), sound: phonetic(p.brand),
    terms: new Set((p.specification || '').split(';').map(normalize).filter(Boolean)) };
}
function comparePair(left, right, i, j) {
  const pair = { leftCompany:i, rightCompany:j, count:0, active:0, historicalCount:0, examples:[] };
  for (const a of left) for (const b of right) {
    if (a.p.number === b.p.number || !a.name || !b.name) continue;
    const same = a.name === b.name;
    const contains = Math.min(a.name.length,b.name.length) >= 3 &&
      (a.name.includes(b.name) || b.name.includes(a.name));
    const sounds = a.sound.length >= 3 && a.sound === b.sound;
    if (!same && !contains && !sounds) continue;
    pair.count++;
    const historical = [a.p,b.p].some(p=>stage(p)==='Histórico');
    if(historical)pair.historicalCount++;
    if(stage(a.p)==='Em vigor'&&stage(b.p)==='Em vigor')pair.active++;
    if (pair.examples.length >= 100) continue;
    const shared = [...a.terms].filter(t => b.terms.has(t));
    const overlap = (a.p.specification || '').split(';').filter(t=>shared.includes(normalize(t))).slice(0,5);
    const related = compatible(a.p.classes,b.p.classes);
    const assessment = [
      same ? 'Mesmo nome após normalização.' : contains ? 'Uma marca contém o nome da outra.' : 'Possível semelhança fonética.',
      overlap.length ? 'Itens em comum nas especificações: '+overlap.join(', ')+'.' :
        related ? 'Classes iguais ou de possível afinidade. Confira o alcance dos itens.' : 'Afinidade de produtos e serviços a verificar.',
      historical ? 'Inclui processo extinto, arquivado, cancelado ou indeferido. Verifique o histórico antes de considerar uma disputa atual.' :
        'Compare a apresentação, a anterioridade e o mercado de cada marca.'
    ].join(' ');
    pair.examples.push({leftCompany:i,rightCompany:j,left:a.p.number,right:b.p.number,brands:[a.p.brand,b.p.brand],sameName:same,relatedClasses:related,historical,assessment});
  }
  return pair;
}
export function explainComparison(companies,focus='',references=[]) {
  return investigate(draftComparison(companies,focus,references));
}
function draftComparison(companies,focus='',references=[]) {
  const key=normalize(focus),sound=phonetic(key);
  const selected=companies.map(c=>({...c,selected:c.results.filter(p=>aliasMatch(normalize(p.brand),key,sound))}));
  const lists=selected.map(c=>c.selected.map(descriptor).sort((a,b)=>Number(stage(a.p)==='Histórico')-Number(stage(b.p)==='Histórico')));
  const pairs=[],matches=[];
  for(let i=0;i<lists.length;i++) for(let j=i+1;j<lists.length;j++) pairs.push(comparePair(lists[i],lists[j],i,j));
  // Distribui o espaço entre todos os pares antes de incluir exemplos adicionais.
  for(let k=0;k<100 && matches.length<100;k++){
    let added=false;
    for(const pair of pairs) if(pair.examples[k] && matches.length<100){matches.push(pair.examples[k]);added=true;}
    if(!added)break;
  }
  const totalMatches=pairs.reduce((n,p)=>n+p.count,0);
  const selectedNumbers=new Set(companies.flatMap(c=>c.results.map(p=>p.number)));
  const allCited=new Set(), administrativeLinks=[],transfers=[];
  selected.forEach((company,companyIndex)=>{
    for(const p of company.selected) for(const h of p.timeline||[]){
      const note=h.complementary_text||'';
      const numbers=[...new Set(note.match(/\b\d{9}\b/g)||[])].filter(n=>n!==p.number);
      for(const n of numbers)if(!selectedNumbers.has(n))allCited.add(n);
      const event={companyIndex,process:p.number,publicationDate:h.publication_date,rpi:h.rpi};
      if(/indeferimento/i.test(h.dispatch_name)&&numbers.length)administrativeLinks.push({...event,referencedNumbers:numbers,text:'Indeferimento publicado com anterioridade citada. Confira o estado atual e eventuais recursos.'});
      if(['565','235'].includes(h.dispatch_code)||/transfer[eê]ncia de titular/i.test(h.dispatch_name)){
        const cedent=normalize(note.match(/\bCED\.\s*(?:\d+\s*)?-?\s*([^*;]+)/i)?.[1]||'');
        const related=cedent?companies.flatMap((other,i)=>i!==companyIndex&&other.results.some(r=>normalize(r.holders)===cedent)?[i]:[]):[];
        transfers.push({...event,note:note.slice(0,500),code:h.dispatch_code,related});
      }
    }
  });
  const cited=[...allCited].slice(0,3);
  const complete=companies.every(c=>c.sourceQueryCompleted);
  return {schemaVersion:3,generatedAt:new Date().toISOString(),focus,companies:selected,matches,administrativeLinks,transfers,
    pairs:pairs.map(({leftCompany,rightCompany,count,active,historicalCount})=>({leftCompany,rightCompany,count,active,historicalCount})),
    citedProcesses:cited.map(number=>({number,process:references.find(p=>p.number===number)||null})),
    conclusions:[
      matches.length?'Há aproximações de nome ou som na seleção. As situações de cada processo precisam ser consideradas.':complete?'Nenhuma aproximação nominal foi detectada na seleção. Uso comercial e direitos de terceiros ainda exigem conferência.':'A cobertura parcial impede descartar aproximações entre as empresas.',
      'O fabricante pode ser diferente do titular. Uma transferência vale para o processo indicado. Licenças, contratos privados e vínculos societários exigem prova própria.',
      'A classe isolada não decide conflito. Compare os produtos, serviços, datas e a possibilidade de confusão. A análise de imagens é visual, a cargo do leitor.'
    ],
    limitations:[
      ...(!complete?['Relatório parcial. Pelo menos uma consulta está pendente ou limitada.']:[]),
      ...(companies.some(c=>c.truncated)?['Exibidos até 120 processos por CNPJ. Use a busca individual para consultar as demais páginas.']:[]),
      ...(totalMatches>matches.length?['Exibidas 100 de '+totalMatches+' aproximações, distribuídas entre os pares.']:[]),
      ...(allCited.size>3?['A confirmação automática está limitada a três referências externas.']:[]),
      'Consulta de marcas publicadas por CNPJ exato. Filiais requerem consulta separada. A comparação não pesquisa contratos nem quadros societários.',
      'Confirme atos, recursos e prazos na RPI e nos autos. Esta triagem não conclui infração ou exclusividade ampla.'
    ],legalSources:LEGAL_SOURCES,macRequired:false,aiUsed:false};
}
async function reference(c,number,readOnly=false){
  const old=c.sql.exec('SELECT payload FROM process_profiles WHERE number=?',number).toArray()[0];
  if(old&&!readOnly){const p=JSON.parse(old.payload);if(p.source.kind==='official-register'&&Date.now()-Date.parse(p.source.checkedAt)<86400000)return p;}
  const day=new Date().toISOString().slice(0,10),w=c.meta('writeBudget',{}),b=c.meta('ownerLookupBudget',{}),q=b.day===day?b:{day,requests:0,queries:0};
  if((w.day===day?w.rows:0)+96>=45000||q.requests+3>500||c.sql.databaseSize>=750000000)throw new RequestError('Consulta referenciada aguarda margem gratuita.',429);
  c.mutate(()=>{c.setMeta('ownerLookupBudget',{...q,requests:q.requests+3});return{};},{maxRows:4});
  const session={};await officialRequest(session,'/pePI/servlet/LoginController?action=login');
  const list=await officialRequest(session,INPI_CONTROLLER,{NumPedido:number,NumGRU:'',NumProtocolo:'',NumInscricaoInternacional:'',Action:'searchMarca',tipoPesquisa:'BY_NUM_PROC'});
  const item=parseProcessList(list.html).records.find(p=>p.number===number);if(!item)throw new Error('Processo citado não confirmado.');
  const detail=await officialRequest(session,item.url),profile=parseOfficialProfile(detail.html,item);
  if(readOnly)return profile;
  const recoveryBookmark=await c.recoveryBookmark();
  c.mutate(()=>{c.write('INSERT INTO process_profiles(number,document,owner,payload,next_check_at,last_error) VALUES(?,?,?,?,?,?) ON CONFLICT(number) DO UPDATE SET payload=excluded.payload,next_check_at=excluded.next_check_at,last_error=excluded.last_error',number,'',profile.holders,JSON.stringify(profile),'2100-01-01T00:00:00.000Z','');c.setMeta('referenceRecovery',{at:new Date().toISOString(),recoveryBookmark});return{};},{maxRows:16,storageCeiling:750000000});
  return profile;
}
export async function compareCompanies(c,input,enqueue=true){
  const documents=comparisonDocuments(input.documents);
  if(!documents)throw new RequestError(comparisonError);
  if(enqueue)for(const document of documents)enqueueLookup(c,document);
  const focus=clean(input.focus).slice(0,120),companies=documents.map(d=>company(c,d)),draft=draftComparison(companies,focus),references=[];
  // Fichas nacionais em cache anteriores à leitura da especificação livre.
  const legacy=draft.companies.flatMap(c=>c.selected).filter(p=>p.officialConfirmed&&p.legacyClasses?.length&&!p.specification);
  for(const p of legacy.slice(0,2)){
    try{
      const current=await reference(c,p.number,true);
      if(normalize(current.holders)===normalize(p.holders)&&current.source.url===p.source.url){
        p.specification=current.specification;p.disclaimer=current.disclaimer;
      }
    }catch{ /* A classe permanece identificada como nacional. */ }
  }
  for(const item of draft.citedProcesses){try{references.push(await reference(c,item.number));}catch{/* A ausência da ficha referenciada permanece explícita. */}}
  for(const cited of draft.citedProcesses)cited.process=references.find(p=>p.number===cited.number)||null;
  return investigate({...draft,userContext:clean(input.context).slice(0,2000)});
}
