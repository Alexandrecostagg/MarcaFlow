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

test('comparação percorre os 15 pares, separa atos de terceiros e distingue coincidência histórica',()=>{
  const companies=Array.from({length:6},(_,i)=>({
    document:String(i),statusCounts:{},sourceQueryCompleted:true,
    results:[{...officialRecords[0],number:String(900000001+i),brand:i<3?'NOME '+i:'SINAL',holders:'EMPRESA '+i,officialConfirmed:true,status:i===4?'Registro extinto':'Registro de marca em vigor',
      timeline:i===3?[{dispatch_name:'Indeferimento do pedido',complementary_text:'Processo 900000006'}]:i===5?[{dispatch_code:'565',complementary_text:'CED. - EMPRESA 4'}]:[]}]
  }));
  const r=explainComparison(companies,'SÍNAL');
  assert.equal(r.pairs.length,15);assert.equal(r.matches.length,3);
  assert.equal(r.pairs.find(p=>p.leftCompany===3&&p.rightCompany===5).active,1);
  assert.equal(r.pairs.at(-1).historicalCount,1);
  assert.equal(r.citedProcesses.length,0);
  assert.deepEqual(r.administrativeLinks[0].referencedNumbers,['900000006']);
  assert.deepEqual(r.transfers[0].related,[4]);
  const html=comparisonDocument(r);
  assert.match(html,/Anterioridade 900000006/);assert.match(html,/EMPRESA 5/);
});
test('corresponsáveis pelo mesmo processo não colidem e o limite de exemplos não omite pares',()=>{
  const c=(offset,n)=>({sourceQueryCompleted:true,results:Array.from({length:n},(_,i)=>({...officialRecords[0],number:String(900000000+offset+i)}))});
  const report=explainComparison([c(0,20),c(0,20),c(40,1)]);
  assert.equal(report.pairs[0].count,380);
  assert.equal(report.matches.length,100);
  assert.ok(report.matches.some(m=>m.leftCompany===1&&m.rightCompany===2));
  assert.match(report.limitations.join(' '),/100 de 420/);
});
test('especificação livre e apostila de classe nacional não são convertidas em Nice',()=>{
  const html=officialDetail().replace(/<table><tr><th>Classe.*?<\/table><\/div><\/td><\/tr><\/table>/,
    '<table><tr><td>Apostila:</td><td>Ressalva</td></tr><tr><td>Classe Nacional</td><td>Sub-Classe Nacional</td><td>Especificação Livre</td></tr><tr><td>10</td><td>20</td><td>Produto específico</td></tr></table>');
  const p=parseOfficialProfile(html,{...officialRecords[0],classes:[],legacyClasses:['10 : 20']});
  assert.equal(p.specification,'Produto específico');assert.equal(p.disclaimer,'Ressalva');assert.deepEqual(p.classes,[]);
});
test('as artes só vêm de fichas oficiais, com tamanho limitado e sem expor a sessão',async()=>{
  const {reportImages}=await import('../workers/inpi-cloud/src/report-images.js');
  const fake={sql:{databaseSize:1},meta:()=>({}),mutate:fn=>fn(),setMeta(){}};
  const process={...officialRecords[0],presentation:'Mista',source:{officialConfirmed:true,url:officialRecords[0].url}};
  const r={companies:[{selected:[process,{...process,number:'123456789',source:{officialConfirmed:true,url:'https://invalid.example/image'}}]}],citedProcesses:[],limitations:[]};
  let calls=0;
  await reportImages(fake,r,async(url,opts)=>{
    calls++;
    if(calls===1)return new Response('ok',{headers:{'set-cookie':'sid=temporary; Path=/'}});
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.headers.cookie,'sid=temporary');
    assert.match(url,/LogoMarcasServletController.*codProcesso=1$/);
    return new Response('<html>indisponível</html>',{headers:{'content-type':'image/jpeg'}});
  });
  assert.equal(calls,2);assert.deepEqual(r.images,{});assert.match(r.limitations.join(' '),/0 de 1/);
  assert.ok(!JSON.stringify(r).includes('temporary'));
});
