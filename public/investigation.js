const short = (s,n=190) => s?.length>n?s.slice(0,n)+'…':s;
const br = value => value.split('-').reverse().join('/');

export function chronology(companies) {
  const rows=[], seen=new Set();
  let limited=false, missing=0;
  companies.forEach((c,company)=>{
    for(const p of c.selected) {
      const publications=p.timeline||[];
      if((p.publicationCount||0)>publications.length || publications.length>=100)limited=true;
      if(!publications.length)missing++;
      function push(date,type,title,detail,link) {
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
          || new Date(date).toISOString().slice(0,10)!==date)return;
        const key=JSON.stringify([company,p.number,date,type,title,detail]);
        if(seen.has(key))return;
        seen.add(key);
        rows.push({company,number:p.number,brand:p.brand,date,type,title,detail,link:link||p.source?.url});
      }
      push(p.filingDate,'Depósito','Depósito');
      push(p.registrationDate,'Concessão','Concessão');
      for(const h of publications) {
        const transfer=['565','235'].includes(h.dispatch_code);
        const name=transfer?'Transferência de titularidade · '+h.dispatch_code:h.dispatch_name||h.dispatch_code||'Publicação';
        push(h.publication_date,'Publicação',name+(h.rpi?' · RPI '+h.rpi:''),h.complementary_text,h.sourceUrl);
      }
      push(p.expiryDate,'Vigência','Fim da vigência indicado na ficha','Data de referência. Verifique prorrogações e a situação atual.');
    }
  });
  rows.sort((a,b)=>a.date.localeCompare(b.date)||a.number.localeCompare(b.number)||a.company-b.company);
  return {rows,limited,missing};
}

export function riskBlocks(report,names,summary,index,group,add) {
  const info=report.investigation;
  group('Investigação de marcas');
  const selected=report.companies.reduce((n,c)=>n+c.selected.length,0);
  const counts=Object.entries(info.levels).map(([level,n])=>level+' ('+n+')');
  const top=report.matches.find(m=>m.risk.score!==null);
  const leaders=report.matches.filter(m=>m.risk.score===top?.risk.score);
  const empty=report.companies.flatMap((c,i)=>!c.selected.length?[names[i]]:[]);
  add(report.focus||'Todas as marcas consultadas',[
    report.companies.length+' empresas · '+selected+' processos na seleção · '+info.total+' aproximações',
    counts.length?counts.join(' · '):'Sem par nominal para pontuar. Verifique sinais figurativos e outros titulares.',
    top?'Maior pontuação observada • '+top.risk.score+'/100 · '+top.risk.level+'. '+leaders.length+(leaders.length===1?' par nessa faixa.':' pares nessa faixa.'):'',
    top?'Primeira conferência • '+leaders.slice(0,3).map(m=>m.left+' × '+m.right).join(', ')+'. Veja os critérios e as fontes abaixo.':'',
    empty.length?'Sem correspondência na seleção • '+empty.join(', ')+'. Verifique o CNPJ e a cobertura antes de tirar conclusões.':'',
    info.partial?'Cobertura parcial. Os indicadores refletem apenas os pares exibidos na análise completa.':'',
    'A pontuação ordena a revisão dos processos. Não mede a probabilidade de infração.',
    report.administrativeLinks.length?'Indeferimentos com citações • '+report.administrativeLinks.length:'',
    report.transfers.length?'Transferências publicadas • '+report.transfers.length:''
  ],{overview:true});
  group('Classificação de risco');
  add('Como ler a prioridade',[
    '0 a 24 · Baixa prioridade / 25 a 49 · Atenção / 50 a 74 · Investigação recomendada / 75 a 100 · Investigação prioritária.',
    'A faixa parte dos pontos confirmados. O limite superior inclui os critérios sem avaliação. As artes exigem revisão visual. Sem evidência suficiente, a análise fica inconclusiva.',
    'Pesos internos do MarcaFlow. Confirme os produtos, o mercado, as datas, as decisões e os recursos nas fontes.'
  ]);
  for(const m of report.matches) {
    const r=m.risk;
    const range=r.score===null?'':' · '+r.score+'/100 observados · até '+r.maximum+' possíveis';
    const factors=(r.factors||[]).map(f=>f.name+' '+(f.points??'–')+'/'+f.weight+' · '+f.reason);
    add(r.level+range,[
      names[m.leftCompany]+' × '+names[m.rightCompany],
      summary(index.get(m.left).p),summary(index.get(m.right).p),
      r.reason,r.evidence,...factors,
      r.score!==null?'Confira a apresentação e compare os itens das duas especificações.':''
    ],{risk:r.level,score:r.score});
  }
}

export function timelineBlocks(report,names,group,add) {
  group('Linha do tempo');
  const {rows,limited,missing}=chronology(report.companies);
  const compact=report.companies.some(c=>c.compact);
  const events=compact?rows.slice(0,20):rows;
  add('Marcos dos processos selecionados',[
    events.length?events.length+' eventos em ordem cronológica. A empresa indicada identifica a carteira consultada, sem presumir titularidade na data do ato.':'Sem eventos datados na seleção disponível.',
    'Depósito e concessão vêm da ficha. Uma publicação na mesma data identifica o ato na RPI. A vigência indicada não confirma renovação.',
    limited||compact?'Histórico abreviado. Consulte as fichas para obter os demais atos.':'',
    missing?'Processos sem publicações na captura • '+missing:''
  ],{timelineSummary:true});
  for(const e of events) {
    add(br(e.date)+' · '+(e.type==='Vigência'&&e.date>report.generatedAt.slice(0,10)?'Previsão · ':'')+e.title,[
      names[e.company]+' · '+e.number+(e.brand?' · '+e.brand:''),
      short(e.detail)
    ],{event:e,link:e.link});
  }
}
