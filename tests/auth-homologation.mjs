import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initializeApp, deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut,deleteUser} from 'firebase/auth';
import * as sdk from 'firebase/firestore';
import {createFirebaseWorkspaceTransport} from '../public/firebase-workspace.js';
import {emptyWorkspace,createWorkspaceSession} from '../public/workspace.js';
import {buildPortalPayload, createPortalToken, portalId} from '../public/portal.js';
const contexts=[];
function context(name){
 const app=initializeApp({apiKey:'fake-api-key',projectId:'demo-marcaflow',appId:'demo-marcaflow'},'qa-'+name+'-'+randomUUID());
 const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
 const db=sdk.getFirestore(app);sdk.connectFirestoreEmulator(db,'127.0.0.1',8088);
 const result={app,auth,db,transport:createFirebaseWorkspaceTransport({auth,db,sdk})};contexts.push(result);return result;
}
const first=context('A'),second=context('A-second'),other=context('B'),publicContext=context('public');
const password=randomUUID(),emailA='qa-a-'+randomUUID()+'@example.invalid',emailB='qa-b-'+randomUUID()+'@example.invalid';
let uidA,uidB;
test.before(async()=>{
 uidA=(await createUserWithEmailAndPassword(first.auth,emailA,password)).user.uid;
 uidB=(await createUserWithEmailAndPassword(other.auth,emailB,password)).user.uid;
 await signInWithEmailAndPassword(second.auth,emailA,password);
});
test.after(async()=>{
 for(const entry of contexts){await sdk.disableNetwork(entry.db);await sdk.terminate(entry.db);}
 for(const entry of [first,other])if(entry.auth.currentUser)await deleteUser(entry.auth.currentUser);
 for(const entry of contexts)if(entry.auth.currentUser)await signOut(entry.auth);
 for(const entry of contexts)await deleteApp(entry.app);
});
test('duas sessões com login real do SDK veem a revisão confirmada e atualizações em tempo real',async()=>{
 const payload=emptyWorkspace();payload.clients.push({id:'sintetico',name:'Cliente sintético'});payload.processes.push({id:'p1',clientId:'sintetico',brand:'MARCA SINTETICA',classes:'35'});
 payload.financial.honorarios.push({id:'h1',value:100,status:'pending'});
 assert.equal(await first.transport.save(uidA,payload,0),1);
 assert.deepEqual((await second.transport.load(uidA)).payload,payload);
 let unsubscribe;
 const observed=new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{unsubscribe?.();reject(Error('Snapshot remoto não confirmado'));},5000);
  unsubscribe=second.transport.watch(uidA,remote=>{if(remote?.revision===2){clearTimeout(timeout);resolve(remote);}},reject);
 });
 payload.processes[0].brand='MARCA ATUALIZADA';await first.transport.save(uidA,payload,1);
 assert.equal((await observed).payload.processes[0].brand,'MARCA ATUALIZADA');unsubscribe();
});
test('contas autenticadas diferentes não conseguem ler ou sobrescrever a carteira uma da outra',async()=>{
 assert.equal(await other.transport.load(uidB),null);
 await assert.rejects(sdk.getDocFromServer(sdk.doc(other.db,'users',uidA,'workspaces','principal')),{code:'permission-denied'});
 await assert.rejects(other.transport.save(uidA,emptyWorkspace(),2),{code:'workspace/session-changed'});
 await other.transport.save(uidB,emptyWorkspace(),0);
 assert.equal((await first.transport.load(uidA)).payload.processes[0].brand,'MARCA ATUALIZADA');
});
test('portal compartilhado é lido sem sessão e bloqueado após expiração e revogação',async()=>{
 const remote=await first.transport.load(uidA);
 const payload=buildPortalPayload(remote.payload,'sintetico');const id=await portalId(createPortalToken());
 const doc=sdk.doc(first.db,'client_portals',id),publicDoc=sdk.doc(publicContext.db,'client_portals',id);
 await sdk.setDoc(doc,{ownedBy:uidA,payload,createdAt:sdk.serverTimestamp(),expiresAt:sdk.Timestamp.fromMillis(Date.now()+2000)});
 assert.equal(publicContext.auth.currentUser,null);
 assert.equal((await sdk.getDocFromServer(publicDoc)).data().payload.clientName,'Cliente sintético');
 await new Promise(resolve=>setTimeout(resolve,2300));
 const expired=context('new-visitor-after-expiry');
 assert.equal(expired.auth.currentUser,null);
 await assert.rejects(sdk.getDocFromServer(sdk.doc(expired.db,'client_portals',id)),{code:'permission-denied'});
 await sdk.deleteDoc(doc);
 const revoked=context('new-visitor-after-revocation');
 await assert.rejects(sdk.getDocFromServer(sdk.doc(revoked.db,'client_portals',id)),{code:'permission-denied'});
});
test('sair invalida o transporte da sessão sem afetar a outra sessão da mesma conta',async()=>{
 await signOut(second.auth);
 await assert.rejects(second.transport.load(uidA),{code:'workspace/session-changed'});
 assert.equal((await first.transport.load(uidA)).revision,2);
});

test('rede desativada no SDK se recupera e atualização adiada por edição chega sem novo evento',async()=>{
 const recovering=context('recovering');
 await signInWithEmailAndPassword(recovering.auth,emailA,password);
 const cache=new Map();let editing=false,receivedRevision=0;
 const session=createWorkspaceSession({storage:{getItem:key=>cache.get(key)??null,setItem:(key,value)=>cache.set(key,value),removeItem:key=>cache.delete(key)},retryMs:20,deferMs:20,canApplyRemote:()=>!editing,transport:{...recovering.transport,watch:(uid,next,error)=>recovering.transport.watch(uid,remote=>{receivedRevision=remote?.revision||0;next(remote);},error)}});
 const eventually=async condition=>{const deadline=Date.now()+10000;while(!condition()){assert.ok(Date.now()<deadline,'Recuperação no SDK não foi confirmada');await new Promise(resolve=>setTimeout(resolve,20));}};
 try{
  await sdk.disableNetwork(recovering.db);
  await session.start(uidA);assert.equal(session.status,'offline');
  await sdk.enableNetwork(recovering.db);
  await eventually(()=>session.status==='synced');
  assert.equal(session.snapshot().revision,2);
  editing=true;
  const remote=await first.transport.load(uidA);remote.payload.processes[0].brand='MARCA APOS RECONEXAO';
  await first.transport.save(uidA,remote.payload,2);
  await eventually(()=>receivedRevision===3);
  assert.equal(session.data.processes[0].brand,'MARCA ATUALIZADA');
  editing=false;
  await eventually(()=>session.snapshot().revision===3);
  assert.equal(session.data.processes[0].brand,'MARCA APOS RECONEXAO');
 }finally{session.close();}
});


test('quota preserva rascunho; recuperação sincroniza uma vez e sobrevive à reabertura com SDK real', async () => {
 const peer=context('quota-peer');await signInWithEmailAndPassword(peer.auth,emailA,password);
 const before=await first.transport.load(uidA),cache=new Map(),sessions=[];
 let blocked=false;
 const storage={getItem:key=>cache.get(key)??null,setItem:(key,value)=>{if(blocked)throw new DOMException('Quota sintética','QuotaExceededError');cache.set(key,value);},removeItem:key=>cache.delete(key)};
 const open=transport=>{const session=createWorkspaceSession({storage,transport,sessionId:'quota-recovery',debounceMs:100000});sessions.push(session);return session;};
 try{
  const session=open(first.transport);await session.start(uidA);
  blocked=true;session.data.clients.push({id:'quota-sintetica',name:'Cliente quota sintética'});
  assert.throws(()=>session.save(),{code:'workspace/storage-error'});
  assert.equal(session.status,'unsaved');assert.equal(session.snapshot().memoryOnly,true);
  assert.equal(session.snapshot().payload.clients.filter(item=>item.id==='quota-sintetica').length,1);
  await session.flush();assert.deepEqual(await peer.transport.load(uidA),before);
  blocked=false;session.retrySave();await session.flush();
  assert.equal(session.status,'synced');assert.equal(session.hasUnpersistedChanges,false);
  const confirmed=await peer.transport.load(uidA);
  assert.equal(confirmed.revision,before.revision+1);
  assert.equal(confirmed.payload.clients.filter(item=>item.id==='quota-sintetica').length,1);
  session.close();
  const reopened=open(peer.transport);await reopened.start(uidA);
  assert.equal(reopened.status,'synced');assert.equal(reopened.snapshot().pending,false);
  assert.deepEqual(reopened.data,confirmed.payload);
 }finally{for(const session of sessions)session.close();}
});

test('migração v2 suporta carteira acima de 900 KB, lote > 450 docs e watch em tempo real', {timeout:60000}, async () => {
 const v2Peer=context('v2-peer');await signInWithEmailAndPassword(v2Peer.auth,emailA,password);
 const current=await first.transport.load(uidA);
 const migratedRev=await first.transport.migrateToV2(uidA,current.payload,current.revision);
 assert.equal(migratedRev,current.revision+1);
 const peerLoaded=await v2Peer.transport.load(uidA);
 assert.equal(peerLoaded.schemaVersion,2);
 assert.deepEqual(peerLoaded.payload,current.payload);

 const large=structuredClone(current.payload);
 const padding='x'.repeat(1800);
 for(let index=0;index<520;index++)large.processes.unshift({id:`v2-${index}`,clientId:'sintetico',brand:`MARCA-${index}`,notes:padding});
 // A janela mede a entrega do snapshot depois do commit, separadamente do
 // custo de gravar 520 documentos no emulador. A escuta já está ativa antes da escrita.
 let unsubscribe,timeout,armTimeout,observedRemote;
 const watched=new Promise((resolve,reject)=>{
  const fail=error=>{clearTimeout(timeout);reject(error);};
  armTimeout=()=>{if(!observedRemote)timeout=setTimeout(()=>fail(Error('Snapshot v2 não confirmado após o commit')),8000);};
  unsubscribe=v2Peer.transport.watch(uidA,remote=>{if(remote?.revision===migratedRev+1){observedRemote=remote;clearTimeout(timeout);resolve(remote);}},fail);
 });
 let observed;
 try{
  // Anexar o consumidor antes de aguardar save evita rejeição sem handler.
  const writing=first.transport.save(uidA,large,migratedRev).then(revision=>{armTimeout();return revision;});
  const [largeRev,snapshot]=await Promise.all([writing,watched]);
  assert.equal(largeRev,migratedRev+1);
  observed=snapshot;
 }finally{clearTimeout(timeout);unsubscribe?.();}
 assert.equal(observed.payload.processes.length,large.processes.length);
 assert.equal(observed.payload.processes[0].id,'v2-519');
 assert.equal(observed.payload.processes.at(-1).id,'p1');
 await assert.rejects(v2Peer.transport.save(uidA,emptyWorkspace(),migratedRev),{code:'workspace/conflict'});
});
