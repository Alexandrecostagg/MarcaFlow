import { normalizeCnpj } from '../../../public/cnpj.js';
import { clean, normalize, phonetic, compatible } from './domain.js';
import { searchOwner } from './profiles.js';
import { officialRequest, INPI_CONTROLLER, parseProcessList, parseOfficialProfile } from './official.js';
import { RequestError } from './errors.js';
import { enqueueLookup } from './owner-lookup.js';

export const LEGAL_SOURCES=[
  {name:'Lei 9.279/1996, arts. 124 XIX, 129 e 133',url:'https://www.planalto.gov.br/ccivil_03/leis/l9279.htm'},
  {name:'Manual de Marcas do INPI',url:'https://manualdemarcas.inpi.gov.br/'},
  {name:'RPI - publicações oficiais',url:'https://revistas.inpi.gov.br/rpi/'}
];
function company(c,document){
  let after='',results=[],snapshot;
  do{const u=new URL('https://private.invalid/search');u.searchParams.set('cnpj',document);u.searchParams.set('limit','30');if(after)u.searchParams.set('after',after);snapshot=searchOwner(c,u);results.push(...snapshot.results);after=snapshot.nextCursor;}while(after&&results.length<120);
  const statusCounts={};for(const p of results)statusCounts[p.status]=(statusCounts[p.status]||0)+1;
  return{document,results,statusCounts,lookup:snapshot.lookup,truncated:Boolean(after),sourceQueryCompleted:snapshot.lookup?.queryCompleted===true&&!after};
}
export function explainComparison(companies,focus='',references=[]){
  const key=normalize(focus),select=p=>!key||normalize(p.brand).includes(key);
  const selected=companies.map(c=>({...c,selected:c.results.filter(select)}));
  const matches=[];
  for(const a of selected[0].selected)for(const b of selected[1].selected){
    const na=normalize(a.brand),nb=normalize(b.brand);
    if(!na||!nb||!(na===nb||na.includes(nb)||nb.includes(na)||phonetic(na)===phonetic(nb)))continue;
    matches.push({left:a.number,right:b.number,brands:[a.brand,b.brand],sameName:na===nb,relatedClasses:compatible(a.classes,b.classes),assessment:'Semelhança nominativa identificada; requer análise das especificações, anterioridades, situação e eventual afinidade mercadológica.'});
    if(matches.length>=100)break;
  }
  const selectedNumbers=new Set(companies.flatMap(c=>c.results.map(p=>p.number)));
  const allCited=[...new Set(selected.flatMap(c=>c.selected.flatMap(p=>(p.timeline||[]).flatMap(h=>[...String(h.complementary_text||'').matchAll(/\b\d{9}\b/g)].map(m=>m[0])))))].filter(n=>!selectedNumbers.has(n)),cited=allCited.slice(0,3);
  const administrativeLinks=selected.flatMap(c=>c.selected.flatMap(p=>(p.timeline||[]).filter(h=>/indeferimento/i.test(h.dispatch_name)&&/\b\d{9}\b/.test(h.complementary_text||'')).map(h=>({process:p.number,publicationDate:h.publication_date,rpi:h.rpi,referencedNumbers:[...new Set([...h.complementary_text.matchAll(/\b\d{9}\b/g)].map(m=>m[0]))],text:'O histórico contém indeferimento com processo anterior citado. Leia a decisão e as movimentações posteriores; isso não determina o resultado de um litígio de uso de marca.'}))));
  return{schemaVersion:1,generatedAt:new Date().toISOString(),focus,companies:selected,matches,administrativeLinks,
    citedProcesses:cited.map(number=>({number,process:references.find(p=>p.number===number)||null})),
    conclusions:[
      matches.length?'Há aproximação nominativa entre processos das duas empresas na seleção. Isso não determina infração ou exclusividade ampla.':'Não foi encontrada coincidência nominativa entre os processos das duas empresas nesta seleção. Esse resultado não afasta conflito de uso, licença, cessão, grupo econômico ou direito de terceiro.',
      'A empresa indicada como fabricante na embalagem pode ser diferente da titular registral. Relações de licença, cessão e controle societário precisam de comprovação própria.',
      'Estar na mesma classe não basta para concluir conflito; estar em classes diferentes não basta para afastá-lo. Compare produtos e serviços efetivamente protegidos e sua afinidade.',
      'Registros antigos, pedidos indeferidos e registros extintos têm efeitos distintos. A data de uso alegada na embalagem não comprova, por si só, prioridade ou titularidade.'
    ],
    limitations:[...(!companies.every(c=>c.sourceQueryCompleted)?['A descoberta ainda está em andamento, limitada ou indisponível para uma das empresas. Relatório parcial.']:[]),...(companies.some(c=>c.truncated)?['Esta comparação está limitada aos primeiros 120 processos de cada empresa; a busca por CNPJ continua paginada.']:[]),...(allCited.length>3?['A confirmação automática de referências está limitada a três processos por relatório para preservar a franquia.']:[]),'A consulta cobre marcas publicadas localizadas por CNPJ na base pública, não patentes, processos sigilosos ou decisões judiciais.','A RPI é o veículo oficial dos atos do INPI. Confirme documentos, prazos e decisões antes de notificar ou protocolar.','A análise é explicativa e preliminar; não conclui infração nem substitui a revisão profissional do caso.'],
    legalSources:LEGAL_SOURCES,macRequired:false,aiUsed:false};
}
async function reference(c,number){
  const old=c.sql.exec('SELECT payload FROM process_profiles WHERE number=?',number).toArray()[0];
  if(old){const p=JSON.parse(old.payload);if(p.source.kind==='official-register'&&Date.now()-Date.parse(p.source.checkedAt)<86400000)return p;}
  const day=new Date().toISOString().slice(0,10),w=c.meta('writeBudget',{}),b=c.meta('ownerLookupBudget',{}),q=b.day===day?b:{day,requests:0,queries:0};
  if((w.day===day?w.rows:0)+96>=45000||q.requests+3>500||c.sql.databaseSize>=750000000)throw new RequestError('Consulta referenciada aguarda margem gratuita.',429);
  c.mutate(()=>{c.setMeta('ownerLookupBudget',{...q,requests:q.requests+3});return{};},{maxRows:4});
  const session={};await officialRequest(session,'/pePI/servlet/LoginController?action=login');
  const list=await officialRequest(session,INPI_CONTROLLER,{NumPedido:number,NumGRU:'',NumProtocolo:'',NumInscricaoInternacional:'',Action:'searchMarca',tipoPesquisa:'BY_NUM_PROC'});
  const item=parseProcessList(list.html).records.find(p=>p.number===number);if(!item)throw new Error('Processo citado não confirmado.');
  const detail=await officialRequest(session,item.url),profile=parseOfficialProfile(detail.html,item);
  const recoveryBookmark=await c.recoveryBookmark();
  c.mutate(()=>{c.write('INSERT INTO process_profiles(number,document,owner,payload,next_check_at,last_error) VALUES(?,?,?,?,?,?) ON CONFLICT(number) DO UPDATE SET payload=excluded.payload,next_check_at=excluded.next_check_at,last_error=excluded.last_error',number,'',profile.holders,JSON.stringify(profile),'2100-01-01T00:00:00.000Z','');c.setMeta('referenceRecovery',{at:new Date().toISOString(),recoveryBookmark});return{};},{maxRows:16,storageCeiling:750000000});
  return profile;
}
export async function compareCompanies(c,input){
  if(!Array.isArray(input.documents)||input.documents.length!==2)throw new RequestError('Informe dois CNPJs.');
  const documents=input.documents.map(normalizeCnpj);
  if(documents.some(d=>!d)||documents[0]===documents[1])throw new RequestError('Informe dois CNPJs válidos e distintos.');
  for(const document of documents)enqueueLookup(c,document);
  const focus=clean(input.focus).slice(0,120),companies=documents.map(d=>company(c,d)),draft=explainComparison(companies,focus),references=[];
  for(const item of draft.citedProcesses){try{references.push(await reference(c,item.number));}catch{/* A ausência da ficha referenciada permanece explícita. */}}
  return {...explainComparison(companies,focus,references),userContext:clean(input.context).slice(0,2000)};
}
