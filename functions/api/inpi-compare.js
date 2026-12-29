import { authenticateRequest, readLimitedJson, json } from '../_shared/firebase-auth.js';
import { inpiBackend } from '../_shared/inpi-backend.js';
import { comparisonDocuments, comparisonError } from '../../public/cnpj.js';

export async function onRequestPost(context) {
  const auth = await authenticateRequest(context.request);
  if (!auth.ok) return auth.response;
  const { payload, errorResponse } = await readLimitedJson(context.request, 10000);
  if (errorResponse) return errorResponse;
  const backend = inpiBackend(context.env || {});
  if (!backend.ready) return json({ error: 'Catálogo em nuvem indisponível.' }, 503);
  const action = payload.action;
  const job = action === 'generate' || action === 'latest';
  const body = job ? { action, uid: auth.uid } : {};
  if (action !== 'latest') {
    const documents = comparisonDocuments(payload.documents);
    if (!documents) return json({ error: comparisonError }, 400);
    Object.assign(body, { documents, focus: String(payload.focus || '').slice(0,120), context: String(payload.context || '').slice(0,2000) });
  }
  const response = await backend.fetch(job ? '/owners/report' : '/owners/compare', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(35000)
  }).catch(() => null);
  if (!response || !response.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'Comparação temporariamente indisponível. Tente novamente em instantes.' }, 503);
  }
  return new Response(response.body, { status: response.status, headers: {
    'content-type':'application/json; charset=utf-8', 'cache-control':'private, no-store', 'x-content-type-options':'nosniff'
  } });
}
