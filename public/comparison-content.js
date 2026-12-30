import {riskBlocks,timelineBlocks} from './investigation.js';
import {formatCnpj} from './cnpj.js';

const date = v => /^\d{4}-\d{2}-\d{2}$/.test(v||'') ? v.split('-').reverse().join('/') : 'não informada';
const label = p => p.brand || (p.presentation==='Figurativa'?'Marca figurativa':'Sem nome informado');
const classes = p => [
  p.classes?.length?'Nice '+p.classes.join(', '):'',
  p.legacyClasses?.length?'Nacional '+p.legacyClasses.join(', '):''
].filter(Boolean).join(' · ') || 'Classe não informada';
const status = p => [p.status || 'Situação indisponível',
  p.expiryDate?'vigência indicada até '+date(p.expiryDate):'',
  p.expiryNeedsReview&&stage(p)!=='Histórico'?'conferir vigência':'',
  p.ownershipNeedsReview?'revisar vínculo com o CNPJ':'',
  p.stale?'ficha desatualizada':''
].filter(Boolean).join(' · ');
const short = (s,n=480) => (s||'').length>n?s.slice(0,n)+'… Consulte a ficha completa.':s;
export function stage(p) {
  if(/aguardando|em exame|em andamento|pendente|em análise/i.test(p.status))return 'Em andamento';
  if(/extint|arquivad|cancelad|indeferid/i.test(p.status))return 'Histórico';
  if(/em vigor/i.test(p.status)&&!p.expiryNeedsReview&&!p.ownershipNeedsReview&&p.officialConfirmed&&!p.stale)return 'Em vigor';
  return 'Conferir';
}
export function safeSource(value) {
  try {
    const url=new URL(value);
    if(url.protocol==='https:'&&!url.username&&!url.password&&['busca.inpi.gov.br','revistas.inpi.gov.br','www.planalto.gov.br','manualdemarcas.inpi.gov.br','marcas.app'].includes(url.hostname))return url.href;
  }catch{ /* Só há link quando a fonte é conhecida. */ }
  return '';
}
export const companyNames=companies=>companies.map((c,i)=>{
    const latest=c.results.slice().sort((a,b)=>String(b.filingDate||'').localeCompare(a.filingDate||'')).find(p=>p.holders&&!p.ownershipNeedsReview);
    return (i+1)+' · '+(latest?.holders||formatCnpj(c.document));
  });
// Blocos comuns ao documento em nuvem, ao relatório na página e à exportação offline.
export function sections(report) {
  const blocks=[];
  const group=title=>blocks.push({title,heading:true});
  const add=(title,lines,extra={})=>blocks.push({title,lines:lines.filter(Boolean),...extra});
  const companies=report.companies;
  const names=companyNames(companies);
  const index=new Map();
  companies.forEach((c,i)=>c.results.forEach(p=>index.set(p.number,{p,i})));
  const summary=p=>[p.number,label(p),p.presentation,classes(p),status(p)].filter(Boolean).join(' · ');
  const detail=p=>{
    const img=report.images?.[p.number];
    add(label(p)+'  /  '+p.number,[
      p.holders, status(p),[p.presentation,classes(p)].filter(Boolean).join(' · '),
      'Depósito '+date(p.filingDate)+(p.registrationDate?' · Concessão '+date(p.registrationDate):''),
      p.specification?'Especificação • '+short(p.specification,900):'Especificação indisponível nesta captura.',
      p.disclaimer?'Apostila • '+short(p.disclaimer):'',
      !img&&/mista|figurativa/i.test(p.presentation)?'Imagem não incorporada. Confira a ficha oficial.':'',
      p.source?.checkedAt?'Consulta em '+date(p.source.checkedAt.slice(0,10))+' · '+p.source.name:''
    ],{image:img,link:p.source?.url});
  };
  if(report.investigation)riskBlocks(report,names,summary,index,group,add);
  group('Resumo por titular');
  add(report.focus?'Marca em análise • '+report.focus:'Portfólios consultados',[
    date(report.generatedAt.slice(0,10))+' · '+companies.length+' empresas · '+(report.pairs?.length||1)+' pares',
    companies.every(c=>c.sourceQueryCompleted)?'Consultas concluídas para os CNPJs informados.':'Relatório parcial. Confira a cobertura de cada empresa.',
    'Nominativa identifica o nome. Mista combina nome e elementos gráficos. Figurativa identifica a imagem.'
  ]);
  companies.forEach((c,i)=>{
    const active=c.selected.filter(p=>stage(p)==='Em vigor');
    const pending=c.results.filter(p=>stage(p)==='Em andamento');
    add(names[i],[
      formatCnpj(c.document)+' · '+c.results.length+' processos · '+(c.compact?'extrato':c.selected.length+' na seleção')+(!c.sourceQueryCompleted?' · parcial':''),
      Object.entries(c.statusCounts).map(([k,v])=>k+' ('+v+')').join(' · '),
      c.compact?'Amostra das fichas selecionadas':active.length?'Em vigor na seleção • '+active.length:'Nenhum registro vigente confirmado na seleção disponível.',
      ...active.slice(0,4).map(summary),active.length>4?'Demais registros no inventário.':'',
      pending.length?'Em andamento no portfólio • '+pending.length:c.sourceQueryCompleted?'Sem pedido identificado em andamento.':'Consulta em andamento ou limitada.',
      ...pending.slice(0,3).map(summary)
    ]);
  });
  const current=companies.flatMap(c=>c.selected).filter(p=>stage(p)==='Em vigor');
  const name=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(name(report.focus)&&companies.every(c=>c.sourceQueryCompleted&&!c.compact)){
    const exact=current.filter(p=>name(p.brand)===name(report.focus)&&/nominativa/i.test(p.presentation));
    add('Nome isolado • '+report.focus,[exact.length?'Registros nominativos vigentes com o nome exato na seleção: '+exact.map(p=>p.number).join(', '):'Nenhum registro nominativo vigente com o nome isolado foi confirmado nos CNPJs consultados. Considere também as formas mistas e os nomes compostos.']);
  }
  const allPairs=report.pairs||[];
  if(allPairs.some(p=>p.count))add('Aproximações por par',allPairs.filter(p=>p.count).map(p=>'Empresas '+(p.leftCompany+1)+' e '+(p.rightCompany+1)+' • '+p.count+' aproximações, das quais '+p.active+' entre registros em vigor e '+p.historicalCount+' com histórico.'));
  if(report.userContext)add('Contexto informado pelo solicitante',[report.userContext,'Relato fornecido para conferência, sem validação pelo INPI.']);
  group('Possíveis conflitos e decisões');
  for(const e of report.administrativeLinks||[]){
    add('Indeferimento • '+e.process,[
      (names[e.companyIndex]||'')+' · RPI '+e.rpi+' · '+date(e.publicationDate),
      ...e.referencedNumbers.map(n=>{
        const item=index.get(n);
        return 'Anterioridade '+n+(item?' · '+names[item.i]+' · '+label(item.p)+' · '+status(item.p):' · conferir ficha citada');
      }),e.text
    ]);
  }
  for(const e of report.transfers||[])add('Transferência publicada • '+e.process,[
    'RPI '+e.rpi+' · '+date(e.publicationDate)+' · '+names[e.companyIndex],e.note,
    e.related?.length?'O nome do cedente também aparece no histórico de '+e.related.map(i=>names[i]).join(', ')+'. Confirmar a identidade pelo CNPJ.':'',
    'Conferir a cadeia de titularidade deste processo. O ato isolado não comprova licença de outro registro.'
  ]);
  for(const pair of report.pairs||[]){
    add(names[pair.leftCompany]+' × '+names[pair.rightCompany],[
      pair.count?'Aproximações na seleção • '+pair.count+' no total, '+pair.active+' entre registros em vigor e '+pair.historicalCount+' envolvendo histórico.':'Sem aproximação nominal detectada na seleção disponível.'
    ]);
    for(const m of report.matches.filter(m=>m.leftCompany===pair.leftCompany&&m.rightCompany===pair.rightCompany)){
      add(m.historical?'Comparação histórica':'Ponto de atenção',[summary(index.get(m.left).p),summary(index.get(m.right).p),m.assessment]);
    }
  }
  add('Como interpretar',report.conclusions);
  if(report.investigation)timelineBlocks(report,names,group,add);
  for(const company of companies){
    const i=companies.indexOf(company);
    group(names[i]);
    add(formatCnpj(company.document),[company.sourceQueryCompleted?'Consulta concluída':'Dados parciais • '+(company.lookup?.status||'pendente'),
      !company.selected.length?'Nenhuma marca localizada na seleção disponível. Verifique outros titulares e eventuais autorizações.':'']);
    if(company.compact)add('Extrato em PDF',['Até quatro fichas por empresa neste extrato. Consulte o HTML completo.']);
    for(const p of company.selected){
      detail(p);
      const events=p.timeline||[];
      if(!report.investigation&&events.length)add('Andamentos • '+p.number,events.slice(0,5).map(h=>date(h.publication_date)+' · RPI '+h.rpi+' · '+h.dispatch_name+' '+short(h.complementary_text,280)));
    }
    const others=company.compact?[]:company.results.filter(p=>!company.selected.some(s=>s.number===p.number));
    if(others.length)add('Outros processos da empresa',['Inclui marcas fora do termo pesquisado.']);
    for(const p of others)add(label(p)+' · '+p.number,[p.holders,[p.presentation,classes(p),status(p)].filter(Boolean).join(' · '),p.lastRpi?'RPI '+p.lastRpi+' · '+p.lastDispatchName:''],{link:p.source?.url});
  }
  if(report.citedProcesses.length){
    group('Processos de terceiros citados');
    add('Titularidade separada',['O registro citado não é atribuído automaticamente às empresas consultadas.']);
    for(const r of report.citedProcesses)if(r.process)detail({...r.process,number:r.number});else add(r.number,['Ficha citada ainda não confirmada.']);
  }
  group('Cobertura e fontes');
  add('Limites da consulta',[...report.limitations,report.investigation?'A linha do tempo reúne as datas disponíveis e até 100 publicações por ficha, conforme o volume. Textos longos são resumidos.':'Até cinco andamentos por ficha selecionada. Textos extensos são resumidos. Consulte as fichas para o teor integral.']);
  for(const s of report.legalSources)add(s.name,[],{link:s.url});
  return blocks;
}
