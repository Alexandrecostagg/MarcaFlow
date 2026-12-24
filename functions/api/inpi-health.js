import { inpiBackend, inpiSyncHealthy } from '../_shared/inpi-backend.js';
import { json } from '../_shared/firebase-auth.js';

// Probe público só de disponibilidade; não retorna processos, carteiras ou
// detalhes do computador. As consultas continuam exigindo Firebase JWT.
export async function onRequestGet({ env }) {
  const backend = inpiBackend(env);
  if (!backend.ready) return json({ status: 'unavailable', configured: backend.configured }, 503);
  try {
    const response = await backend.fetch('/ready', { signal: AbortSignal.timeout(8000) });
    const health = response.ok ? await response.json() : null;
    if (!health?.ok || !(health.totalProcesses > 0) || !inpiSyncHealthy(health)) throw new Error('Índice ou atualização RPI não prontos.');
    return json({ status: 'ok', configured: true, lastRpi: String(health.lastRpi || ''), coverage: 'imported-editions-only' });
  } catch {
    return json({ status: 'unavailable', configured: true }, 503);
  }
}
