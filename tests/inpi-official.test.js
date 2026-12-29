import test from'node:test';import assert from'node:assert/strict';
import{parseOwners,parseProcessList,parseOfficialProfile,officialRequest,officialUrl}from'../workers/inpi-cloud/src/official.js';
import{explainComparison}from'../workers/inpi-cloud/src/comparison.js';
import{comparisonDocument}from'../public/company-comparison.js';
import{ownersHtml,listHtml,officialDetail,officialRecords,officialOwner}from'./fixtures/inpi-official.js';
test('consulta oficial reconhece nomes antigos, lista paginada e dados completos da ficha sem confundir tooltip ou CAPTCHA de download',()=>{
  assert.equal(parseOwners(ownersHtml(['NOME ANTIGO',officialOwner])).owners.length,2);
  const list=parseProcessList(listHtml());assert.equal(list.total,3);assert.equal(list.next.endsWith('page=2'),true);assert.equal(list.records[0].status,'Registro de marca em vigor');assert.deepEqual(list.records[0].classes,['30']);
  const p=parseOfficialProfile(officialDetail(),officialRecords[0]);assert.equal(p.brand,'MARCA SINTETICA');assert.equal(p.expiryDate,'2031-01-01');assert.equal(p.specification,'Arroz; Café; Farinhas');assert.equal(p.source.officialConfirmed,true);
  assert.throws(()=>parseOfficialProfile(officialDetail(),{...officialRecords[0],number:'900000099'}));
  assert.throws(()=>parseOwners('<p>Serviço indisponível</p>'));assert.throws(()=>parseOwners('<p>Digite o CAPTCHA para continuar</p>'));
  assert.deepEqual(parseOwners(ownersHtml([])).owners,[]);
});
test('marca figurativa sem elemento nominativo continua sendo um processo válido',()=>{
  const input={...officialRecords[0],brand:'-'};
  const html=officialDetail({...input,brand:''}).replace('Nominativa','Figurativa');
  const result=parseOfficialProfile(html,input);
  assert.equal(result.brand,'');assert.equal(result.presentation,'Figurativa');assert.equal(result.number,input.number);assert.equal(result.expiryDate,'2031-01-01');
  assert.throws(()=>parseOfficialProfile(html.replace('Figurativa','Nominativa'),{...input,brand:'MARCA'}));
});
test('sessões oficiais ficam isoladas, redirecionamentos externos e páginas sem resultado confirmado falham',async()=>{
  assert.throws(()=>officialUrl('https://evil.invalid/pePI/'));assert.throws(()=>officialUrl('/pePI/servlet/LoginController?action=logingovbr'));
  const one={},two={};let count=0;
  const f=async(url,init)=>{count++;if(count===1){assert.equal(init.headers.cookie,undefined);return new Response('ok',{headers:{'content-type':'text/html;charset=utf-8','set-cookie':'JSESSIONID=synthetic; Path=/pePI; HttpOnly'}});}assert.equal(init.headers.cookie,'JSESSIONID=synthetic');return new Response('ok');};
  await officialRequest(one,'/pePI/servlet/LoginController?action=login',undefined,f);await officialRequest(one,'/pePI/servlet/LoginController?action=login',undefined,f);assert.equal(two.cookies,undefined);
  await assert.rejects(officialRequest({},'/pePI/servlet/LoginController?action=login',undefined,async()=>new Response(null,{status:302,headers:{location:'https://evil.invalid/'}})));
});
test('comparação não atribui registro de terceiro ao fabricante e exporta relatório com texto escapado',()=>{
  const p={number:'900000001',brand:'MARCA SINTETICA',classes:['30'],holders:officialOwner,status:'Indeferido',timeline:[{complementary_text:'Processo 900000099'}]};
  const companies=[{document:'12ABC34501DE35',results:[p],statusCounts:{Indeferido:1},sourceQueryCompleted:true},{document:'11222333000181',results:[{...p,number:'900000002',brand:'MARCA DIFERENTE'}],statusCounts:{Registrada:1},sourceQueryCompleted:true}];
  const report=explainComparison(companies,'MARCA SINTETICA',[{number:'900000099',holders:'TERCEIRO',brand:'MARCA SINTETICA',source:{url:'https://busca.inpi.gov.br/pePI/'}}]);
  assert.equal(report.matches.length,0);assert.equal(report.citedProcesses[0].process.holders,'TERCEIRO');assert.match(report.conclusions[1],/fabricante/);assert.equal(report.aiUsed,false);
  report.userContext='<script>instrução externa</script>';const html=comparisonDocument(report);assert.equal(html.includes('<script>'),false);assert.match(html,/&lt;script&gt;/);assert.match(html,/não é atribuído automaticamente/);
});
