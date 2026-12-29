import test from 'node:test';
import assert from 'node:assert/strict';
import { searchConfiguration, validateInpiSearch } from '../scripts/inpi-search-validation.mjs';
const query={validationId:'11111111-1111-4111-8111-111111111111',number:'818000001',brand:'Marca sintética',classes:['30']};
const snapshot={completed:true,completedAt:new Date(Date.now()-1000).toISOString(),macRequired:false,range:{imported:31,remaining:0,expected:31}};
function fixture({failed=false,controlMissing=false}={}){
 const calls=[];const fetchImpl=async(url,options)=>{
  calls.push({url:String(url),options});
  if(String(url).includes('accounts:signUp'))return Response.json({idToken:'synthetic-id-token'});
  if(String(url).includes('accounts:delete'))return Response.json({});
  assert.equal(new URL(url).origin,'https://marcaflow.pages.dev');assert.equal(options.headers.authorization,'Bearer synthetic-id-token');
  const payload=JSON.parse(options.body);
  if(payload.number==='000568651')return Response.json({fallback:false,lastRpi:'2920',total:controlMissing?0:1,results:controlMissing?[]:[{number:'000568651'}]});
  if(failed)return Response.json({error:'PRIVATE-ERROR synthetic-id-token'},{status:503});
  return Response.json({fallback:false,lastRpi:'2920',total:0,results:[]});
 };
 return {calls,run:(extra={})=>validateInpiSearch({query,snapshot,positiveNumber:'000568651',fetchImpl,...extra})};
}
test('busca autenticada com resultado vazio é válida, controle positivo funciona e conta é removida',async()=>{
 const f=fixture(),result=await f.run();assert.equal(result.summary.status,'passed');assert.equal(result.summary.catalogCompleted,true);assert.equal(result.summary.numberFound,false);assert.equal(result.summary.syntheticAccountRemoved,true);assert.deepEqual(result.summary.queryCounts,{number:0,brand:0,brandClass:0});
 assert.equal(f.calls.filter(c=>c.url.endsWith('/api/inpi-search')).length,4);
 assert.ok(f.calls.at(-1).url.includes('accounts:delete'));assert.equal(JSON.stringify(result.summary).includes(query.brand),false);assert.equal(JSON.stringify(result.summary).includes('synthetic-id-token'),false);
});
test('erro na busca ou controle ausente nunca vira sucesso e ainda remove identidade',async()=>{
 for(const options of [{failed:true},{controlMissing:true}]){const f=fixture(options);await assert.rejects(f.run());assert.ok(f.calls.at(-1).url.includes('accounts:delete'));}
});
test('destino e configuração inválidos não enviam tokens nem criam conta',async()=>{
 const f=fixture();await assert.rejects(f.run({base:'https://another.invalid'}));assert.equal(f.calls.length,0);
 assert.throws(()=>searchConfiguration({...query,classes:['46']}));assert.throws(()=>searchConfiguration({...query,validationId:'company-cnpj'}));
  assert.throws(()=>searchConfiguration({...query,brand:'!!'}));
});
