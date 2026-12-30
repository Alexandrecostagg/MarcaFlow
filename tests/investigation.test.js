import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {explainComparison} from '../workers/inpi-cloud/src/comparison.js';
import {priority} from '../workers/inpi-cloud/src/investigation.js';
import {chronology} from '../public/investigation.js';
import {renderComparison,comparisonDocument,bindInvestigation} from '../public/company-comparison.js';
import {renderPdf} from '../workers/inpi-cloud/src/report-pdf.js';

const fixture=(i,overrides={})=>({
  number:String(900000000+i),brand:'Nuvem Sintética',holders:'Empresa '+i,classes:['30'],
  specification:'Chá; Açúcar',officialConfirmed:true,filingDate:'201'+i+'-05-13',
  status:'Registro de marca em vigor',registrationDate:'2020-04-10',expiryDate:'2090-04-10',
  timeline:[],...overrides
});
const company=(...results)=>({document:'11222333000181',results,statusCounts:{},sourceQueryCompleted:true});
const pair=(a,b)=>explainComparison([company(fixture(1,a)),company(fixture(2,b))]).matches[0].risk;

test('prioridade usa os limites propostos e expõe a margem sem observação',()=>{
  assert.deepEqual([0,24,25,49,50,74,75,100].map(priority),[
    'Baixa prioridade','Baixa prioridade','Atenção','Atenção','Investigação recomendada',
    'Investigação recomendada','Investigação prioritária','Investigação prioritária'
  ]);
  const r=pair();
  assert.equal(r.score,80);assert.equal(r.maximum,100);
  assert.equal(r.factors.reduce((n,f)=>n+f.weight,0),100);
  assert.equal(r.factors.find(f=>f.name==='Imagem').points,null);
  assert.equal(pair({timeline:[{dispatch_name:'Indeferimento do pedido',rpi:'2700',complementary_text:'Processo 900000002'}]}).score,85);
  assert.equal(pair({classes:[],legacyClasses:['30 : 20']}).score,68);
  assert.equal(pair({classes:[],legacyClasses:['30 : 20']}).maximum,100);
  assert.equal(pair({filingDate:'2010-02-30'}).score,70);
  assert.equal(pair({brand:'Nuvem SINTETICA'}).score,r.score);
});

test('ficha vencida, incompleta ou divergente não recebe nota de baixo risco',()=>{
  for(const change of [{stale:true},{ownershipNeedsReview:true},{status:'A confirmar'},{refreshWarning:'Erro'},
    {officialConfirmed:false},{expiryDate:'2000-02-20'},{expiryDate:''},{expiryNeedsReview:true}]){
    const r=pair(change);assert.equal(r.score,null);assert.equal(r.level,'Inconclusivo');
  }
  const pending=pair({status:'Aguardando exame de recurso contra pedido indeferido',expiryDate:''});
  assert.equal(pending.score,72);
  for(const status of ['Registro extinto','Pedido indeferido','Cancelado','Arquivado']){
    const r=pair({status});assert.equal(r.level,'Histórico');assert.equal(r.score,null);
  }
});

test('investigação separa o indeferimento, a transferência e a empresa sem marca no foco',async()=>{
  const first=fixture(1,{brand:'Chá NUVEM SINTÉTICA',classes:[],legacyClasses:['30 : 10']});
  const refused=fixture(2,{status:'Pedido indeferido',expiryDate:'',registrationDate:'',timeline:[
    {rpi:'2700',publication_date:'2022-01-01',dispatch_name:'Indeferimento do pedido',complementary_text:'Processo 900000003'}
  ]});
  const last=fixture(3,{timeline:[{dispatch_code:'565',publication_date:'2021-04-10',rpi:'2600',complementary_text:'CED. - EMPRESA 4'}]});
  const r=explainComparison([company(first,refused),company(fixture(4,{brand:'Outro'})),company(last)],'NUVEM');
  assert.equal(r.investigation.assessed,1);assert.equal(r.investigation.total,2);
  assert.equal(r.matches[1].risk.level,'Histórico');
  assert.match(r.matches[1].risk.evidence,/2700/);
  assert.deepEqual(r.transfers[0].related,[1]);
  assert.equal(r.companies[1].selected.length,0);
  const doc=comparisonDocument(r);
  assert.ok(doc.includes('Classificação de risco')&&doc.includes('Linha do tempo'));
  assert.match(doc,/Transferência de titularidade · 565/);
  assert.ok(!doc.includes('data-filter='));
  assert.equal(Buffer.from(await renderPdf(r)).subarray(0,5).toString(),'%PDF-');
});

test('cronologia ordena, preserva despachos distintos, ignora datas inválidas e limitações ficam visíveis',()=>{
  const event={rpi:'2500',dispatch_name:'Exame',publication_date:'2017-01-01'};
  const p=fixture(1,{publicationCount:9,timeline:[event,{...event,dispatch_name:'Decisão'},event,{...event,publication_date:'2017-02-30'}]});
  const r=explainComparison([company(p),{...company(),sourceQueryCompleted:false}]);
  const {rows,limited}=chronology(r.companies);
  assert.deepEqual(rows.map(e=>e.type),['Depósito','Publicação','Publicação','Concessão','Vigência']);
  assert.ok(limited&&r.investigation.partial);
  assert.match(comparisonDocument(r),/Histórico abreviado/);
  assert.equal(r.investigation.assessed,0);
});

test('filtros combinados e limpeza não alteram o relatório exportado nem injetam HTML',()=>{
  const event={rpi:'2500',dispatch_name:'<script>externo</script>',publication_date:'2017-01-01',sourceUrl:'https://example.invalid/'};
  const r=explainComparison([company(fixture(1,{timeline:[event]})),company(fixture(2))]);
  const dom=new JSDOM(renderComparison(r,true));
  const d=dom.window.document;
  bindInvestigation(d);
  const filter=(key,value)=>{
    const el=d.querySelector('[data-filter="'+key+'"]');
    el.value=value;el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  };
  const visible=()=>d.querySelectorAll('[data-event]:not([hidden])').length;
  assert.equal(visible(),7);
  filter('company','0');assert.equal(visible(),4);
  filter('type','Publicação');assert.equal(visible(),1);
  filter('process','900.000.002');assert.equal(visible(),0);
  assert.equal(d.querySelector('script,a[href^="https://example.invalid"]'),null);
  assert.match(comparisonDocument(r),/001/);
  d.querySelector('[data-clear]').click();assert.equal(visible(),7);
  dom.window.close();
});
