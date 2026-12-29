import { authenticateRequest, readLimitedJson, json } from '../_shared/firebase-auth.js';
import { inpiBackend } from '../_shared/inpi-backend.js';
import { normalizeCnpj } from '../../public/cnpj.js';

export async function onRequestPost(context){
  const auth=await authenticateRequest(context.request);if(!auth.ok)return auth.response;
  const {payload,errorResponse}=await readLimitedJson(context.request,4096);if(errorResponse)return errorResponse;
  if(!Array.isArray(payload.documents)||payload.documents.length!==2)return json({error:'Informe dois CNPJs.'},400);
  const documents=payload.documents.map(normalizeCnpj);
  if(documents.some(d=>!d)||documents[0]===documents[1])return json({error:'Informe dois CNPJs válidos e distintos.'},400);
  const backend=inpiBackend(context.env||{});if(!backend.ready)return json({error:'Catálogo em nuvem indisponível.'},503);
  const response=await backend.fetch('/owners/compare',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({documents,focus:String(payload.focus||'').slice(0,120),context:String(payload.context||'').slice(0,2000)}),signal:AbortSignal.timeout(35000)}).catch(()=>null);
  if(!response)return json({error:'Comparação temporariamente indisponível. Os dados em nuvem estão preservados.'},503);
  return json(await response.json(),response.status);
}
