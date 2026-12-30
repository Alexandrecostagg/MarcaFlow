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
    const result = json({ status: 'ok', configured: true, lastRpi: String(health.lastRpi || ''), coverage: 'imported-editions-only' });
    // Um sinal agregado basta para o monitor. Os saldos e as categorias continuam privados.
    const { writeBudget: budget, costLimits: limits, storage } = health;
    const today = budget?.day === new Date().toISOString().slice(0, 10);
    const near = (used, limit) => limit > 0 && used >= limit * 0.8;
    const high = today && (near(budget.rows, limits?.dailyWrites) ||
      Object.entries(limits?.dailyOperations || {}).some(([key, limit]) => near(budget.operations?.[key], limit)));
    if (high || near(storage?.bytes, storage?.historicalCeilingBytes)) result.headers.set('x-catalog-budget', 'near-limit');
    return result;
  } catch {
    return json({ status: 'unavailable', configured: true }, 503);
  }
}
