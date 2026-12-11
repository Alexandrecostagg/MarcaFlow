import {
  json,
  authenticateRequest,
  readLimitedJson,
  sanitizeText,
  resolveBackendBaseUrl
} from "../_shared/firebase-auth.js";

function backendHeaders(env) {
  const headers = { accept: "application/json" };
  if (env.INPI_SERVICE_TOKEN) {
    headers.authorization = `Bearer ${env.INPI_SERVICE_TOKEN}`;
  }
  return headers;
}

async function queryBackend(env, { q, classes, number, limit }) {
  const baseUrl = resolveBackendBaseUrl(env.INPI_INDEX_URL);
  if (!baseUrl) {
    return json({
      error: "Serviço próprio de índice INPI (INPI_INDEX_URL) não configurado.",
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

  if (!query && !cleanNumber) {
    return json({ error: "Informe a marca ou o número do processo para pesquisar.", fallback: true, results: [] }, 400);
  }

  const params = new URLSearchParams({ limit: String(cappedLimit) });
  if (query) params.set("q", query);
  if (cleanNumber) params.set("number", cleanNumber);
  if (cleanClasses) params.set("classes", cleanClasses);

  const response = await fetch(`${baseUrl}/search?${params.toString()}`, {
    method: "GET",
    headers: backendHeaders(env),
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
    limit: payload.limit || 30
  });
}

export function onRequestOptions() {
  return json({});
}
