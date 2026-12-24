import {
  json,
  authenticateRequest,
  readLimitedJson,
  sanitizeText
} from "../_shared/firebase-auth.js";
import { inpiBackend, inpiSyncHealthy } from '../_shared/inpi-backend.js';

function sanitizeProcesses(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 5000).map(item => ({
    id: sanitizeText(item?.id).slice(0, 120),
    number: String(item?.number || "").replace(/\D/g, "").slice(0, 20),
    brand: sanitizeText(item?.brand).slice(0, 160),
    classes: sanitizeText(item?.classes).slice(0, 120),
    status: sanitizeText(item?.status).slice(0, 80),
    flowStage: sanitizeText(item?.flowStage).slice(0, 80),
    nextAction: sanitizeText(item?.nextAction).slice(0, 200),
    owner: sanitizeText(item?.owner).slice(0, 120)
  }));
}

export async function onRequestGet(context) {
  const auth = await authenticateRequest(context.request);
  if (!auth.ok) return auth.response;

  const env = context.env || {};
  const backend = inpiBackend(env);
  if (!backend.configured) {
    return json({ configured: false, ok: false, fallback: true }, 200);
  }
  if (!backend.ready) return json({ configured: true, ok: false, fallback: true, error: 'Autenticação do serviço INPI não configurada.' }, 200);

  const response = await backend.fetch('/ready', {
    method: "GET",
    signal: AbortSignal.timeout(8000)
  }).catch(() => null);

  if (!response || !response.ok) {
    return json({ configured: true, ok: false, fallback: true, error: "Serviço próprio INPI inacessível no momento." }, 200);
  }
  const health = await response.json().catch(() => ({}));
  return json({ configured: true, fallback: false, ...health, ok: Boolean(health.ok) && inpiSyncHealthy(health) }, 200);
}

export async function onRequestPost(context) {
  const auth = await authenticateRequest(context.request);
  if (!auth.ok) return auth.response;

  const env = context.env || {};
  const backend = inpiBackend(env);
  if (!backend.ready) {
    return json({
      error: "Serviço próprio de monitoramento RPI ou autenticação do serviço não configurados.",
      fallback: true
    }, 503);
  }

  const { payload, errorResponse } = await readLimitedJson(context.request, 524288);
  if (errorResponse) return errorResponse;

  if (payload.syncFirst) {
    const syncRes = await backend.fetch('/rpi/sync', {
      method: "POST",
      signal: AbortSignal.timeout(30000)
    }).catch(() => null);
    if (!syncRes || !syncRes.ok) {
      const errData = syncRes ? await syncRes.json().catch(() => ({})) : {};
      return json({ error: errData.error || "Falha ao sincronizar nova edição da RPI no serviço próprio.", fallback: true }, 502);
    }
  }

  const processes = sanitizeProcesses(payload.processes);
  const requestedRpi = sanitizeText(payload.rpi).slice(0, 40);
  const analyzeRes = await backend.fetch('/portfolio/analyze', {
    method: "POST",
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ processes, ...(requestedRpi ? { rpi: requestedRpi } : {}) }),
    signal: AbortSignal.timeout(30000)
  }).catch(() => null);

  if (!analyzeRes) {
    return json({ error: "Serviço próprio INPI temporariamente indisponível.", fallback: true }, 503);
  }
  const result = await analyzeRes.json().catch(() => ({}));
  if (!analyzeRes.ok) {
    return json({ error: result.error || "Não foi possível analisar a carteira contra a RPI.", fallback: true }, analyzeRes.status);
  }
  return json({ ...result, fallback: false }, 200);
}

export function onRequestOptions() {
  return json({});
}
