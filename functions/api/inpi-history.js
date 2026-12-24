import { inpiBackend, inpiSyncHealthy } from '../_shared/inpi-backend.js';
import { json } from '../_shared/firebase-auth.js';

// Somente progresso agregado: nunca encaminhar o objeto health inteiro.
export async function onRequestGet({ env }) {
  const backend = inpiBackend(env);
  const unavailable = () => json({ status: 'unavailable', completed: false }, 503);
  if (!backend.ready) return unavailable();
  try {
    const response = await backend.fetch('/ready', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return unavailable();
    const health = await response.json(), plan = health.history, range = plan?.range;
    if (health.ok !== true || !inpiSyncHealthy(health) || health.hosting !== 'cloudflare-sqlite' || health.macRequired !== false || !Number.isInteger(health.totalProcesses) || health.totalProcesses <= 0) return unavailable();
    if (!range || !Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from < 1 || range.to < range.from || range.to - range.from > 520) return unavailable();
    const expected = range.to - range.from + 1;
    if (range.expected !== expected || !Number.isInteger(range.imported) || range.imported < 0 || range.imported > expected || !Array.isArray(range.missing)) return unavailable();
    const missing = range.missing;
    if (new Set(missing).size !== missing.length || missing.some(n => !Number.isInteger(n) || n < range.from || n > range.to) || range.imported + missing.length !== expected || plan.remaining !== missing.length) return unavailable();
    const phases = ['running', 'waiting-retry', 'paused-budget', 'paused-storage', 'paused-user', 'completed'];
    if (!phases.includes(plan.status) || (plan.status === 'completed' && missing.length)) return unavailable();
    const timestamp = value => { const time = typeof value === 'string' ? Date.parse(value) : NaN; return Number.isFinite(time) ? new Date(time).toISOString() : null; };
    return json({
      status: 'ok', checkedAt: new Date().toISOString(), hosting: 'cloudflare-sqlite', macRequired: false,
      range: { from: range.from, to: range.to, expected, imported: range.imported, remaining: missing.length },
      phase: plan.status, completed: plan.status === 'completed' && missing.length === 0,
      totalProcesses: health.totalProcesses,
      updatedAt: timestamp(plan.updatedAt), completedAt: timestamp(plan.completedAt),
      eligibleAfter: timestamp(plan.nextRunAt)
    });
  } catch { return unavailable(); }
}
