import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFirestoreSnapshot } from '../scripts/firestore-snapshot.js';
const root='projects/marcaflow-inpi/databases/(default)/documents';
test('snapshot pagina e preserva subcoleções cujo documento pai não existe', async () => {
 const api={post:async (path,body)=>({body:{collectionIds:path===`/v1/${root}:listCollectionIds`?['users']:path.includes('/users/owner:')?['workspaces']:[]}}),get:async (path,opts)=>{
  assert.equal(opts.queryParams.readTime,'2026-12-01T00:00:00.000Z');
  if(path.endsWith('/users'))return {body:{documents:[{name:root+'/users/owner'}]}};
  return {body:{documents:[{name:root+'/users/owner/workspaces/principal',fields:{payload:{mapValue:{fields:{}}}},createTime:'2026-01-01T00:00:00Z'}]}};
 }};
 const snapshot=await collectFirestoreSnapshot(api,{readTime:'2026-12-01T00:00:00.000Z'});
 assert.equal(snapshot.documents.length,1);assert.match(snapshot.documents[0].name,/workspaces/);
});
test('falha de leitura interrompe o snapshot em vez de declarar cópia parcial',async()=>{
 await assert.rejects(collectFirestoreSnapshot({post:async()=>{throw Error('unavailable');}}),/unavailable/);
});
