import {
  json,
  authenticateRequest,
  readLimitedJson,
  sanitizeText
} from "../_shared/firebase-auth.js";
import { inpiBackend } from '../_shared/inpi-backend.js';
import { normalizeCnpj } from '../../public/cnpj.js';

async function queryBackend(env, { q, classes, number, cnpj, after, limit, discover = false }) {
  const backend = inpiBackend(env);
  if (!backend.ready) {
    return json({
      error: "Serviço próprio de índice INPI ou autenticação do serviço não configurados.",
      fallback: true,
      results: []
    }, 503);
  }

  const query = sanitizeText(q).slice(0, 120);
  const cleanNumber = String(number || "").replace(/\D/g, "").slice(0, 20);
  const cleanClasses = Array.isArray(classes)
    ? classes.map(c => sanitizeText(c)).filter(Boolean).slice(0, 45).join(",")
    : sanitizeText(classes).slice(0, 120);
  const cappedLimit = Math.max(1, Math.min(100, Number(limit) || 30));
  const document = cnpj ? normalizeCnpj(cnpj) : '';
  if (cnpj && !document) return json({ error: 'Informe um CNPJ válido.', fallback: true, results: [] }, 400);
  if (document && (query || cleanNumber)) return json({ error: 'Pesquise pelo CNPJ separadamente da marca ou processo.', fallback: true, results: [] }, 400);
  if (after && !/^\d{9}$/.test(String(after))) return json({ error: 'Paginação inválida.', fallback: true, results: [] }, 400);

  if (!query && !cleanNumber && !document) {
    return json({ error: "Informe a marca, o número do processo ou o CNPJ para pesquisar.", fallback: true, results: [] }, 400);
  }

  const params = new URLSearchParams({ limit: String(cappedLimit) });
  if (query) params.set("q", query);
  if (cleanNumber) params.set("number", cleanNumber);
  if (cleanClasses) params.set("classes", cleanClasses);
  if (document) params.set('cnpj', document);
  if (after) params.set('after', after);

  const response = await backend.fetch(document && discover ? '/owners/lookup' : `/search?${params.toString()}`, {
    method: document && discover ? 'POST' : 'GET',
    ...(document && discover ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cnpj: document, after: after || '', limit: Math.min(30,cappedLimit) }) } : {}),
    signal: AbortSignal.timeout(12000)
  }).catch(() => null);

  if (!response) {
    return json({ error: "Serviço próprio INPI temporariamente indisponível.", fallback: true, results: [] }, 503);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return json({ error: data.error || "Falha na consulta ao índice próprio INPI.", fallback: true, results: [] }, response.status);
  }
  return json({ ...data, fallback: false }, 200);
}

export async function onRequestGet(context) {
  const auth = await authenticateRequest(context.request);
  if (!auth.ok) return auth.response;
  const url = new URL(context.request.url);
  return queryBackend(context.env || {}, {
    q: url.searchParams.get("q") || url.searchParams.get("brand") || "",
    classes: url.searchParams.get("classes") || "",
    number: url.searchParams.get("number") || "",
    cnpj: url.searchParams.get('cnpj') || '',
    after: url.searchParams.get('after') || '',
    limit: url.searchParams.get("limit") || 30
  });
}

export async function onRequestPost(context) {
  const auth = await authenticateRequest(context.request);
  if (!auth.ok) return auth.response;
  const { payload, errorResponse } = await readLimitedJson(context.request, 8192);
  if (errorResponse) return errorResponse;
  return queryBackend(context.env || {}, {
    q: payload.brand || payload.q || "",
    classes: payload.classes || "",
    number: payload.number || "",
    cnpj: payload.cnpj || '',
    after: payload.after || '',
    discover: true,
    limit: payload.limit || 30
  });
}

export function onRequestOptions() {
  return json({});
}
