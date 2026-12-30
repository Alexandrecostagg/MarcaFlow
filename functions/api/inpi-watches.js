import {authenticateRequest,readLimitedJson,json} from '../_shared/firebase-auth.js';
import {inpiBackend} from '../_shared/inpi-backend.js';

export async function onRequestPost(context){
  const auth=await authenticateRequest(context.request);
  if(!auth.ok)return auth.response;
  const {payload,errorResponse}=await readLimitedJson(context.request,4096);
  if(errorResponse)return errorResponse;
  const {action,brand,numbers,classes,id,key}=payload||{};
  if(!['list','count','create','pause','resume','remove','read','unread'].includes(action))
    return json({error:'Ação de monitoramento inválida.'},400);
  const backend=inpiBackend(context.env);
  if(!backend.ready)return json({error:'Central temporariamente indisponível.'},503);
  const response=await backend.fetch('/watches',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({uid:auth.uid,action,brand,numbers,classes,id,key}),signal:AbortSignal.timeout(12000)
  }).catch(()=>null);
  if(!response?.headers.get('content-type')?.includes('application/json'))return json({error:'Central indisponível. Tente novamente.'},503);
  return new Response(response.body,{status:response.status,headers:{
    'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'
  }});
}
