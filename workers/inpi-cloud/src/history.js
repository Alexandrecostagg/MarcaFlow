export const HISTORY_WRITE_CEILING = 45000;
export const HISTORY_STORAGE_CEILING = 750000000;
export const HISTORY_INTERVAL_MS = 60000;
export function coverage(state, from, to) {
  const present = new Set((state.editions || []).map(e => Number(e.rpi)));
  const ids = [...present].sort((a, b) => a - b);
  from ??= ids[0]; to ??= Number(state.lastRpi || ids.at(-1));
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from > 100000) throw new RangeError('Intervalo histórico inválido.');
  const missing = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter(n => !present.has(n));
  return { from, to, expected: to - from + 1, imported: to - from + 1 - missing.length, missing, contiguous: !missing.length };
}
export function tomorrowUtc(now = Date.now()) {
  const date = new Date(now); date.setUTCHours(24, 1, 0, 0); return date.getTime();
}
export function historyAdmission({ rows = 0, lastRows = 0, requiredRows = 0, storageBytes = 0 }) {
  const estimate = Math.max(10000, Math.ceil(lastRows * 1.5), requiredRows);
  if (storageBytes >= HISTORY_STORAGE_CEILING) return { allowed: false, reason: 'paused-storage', estimate };
  if (rows + estimate + 32 > HISTORY_WRITE_CEILING) return { allowed: false, reason: 'paused-budget', estimate };
  return { allowed: true, estimate };
}
export function publicHistory(plan, state) {
  if (!plan) return null;
  const { recoveryBookmark, ...safe } = plan;
  void recoveryBookmark;
  const range = coverage(state, plan.from, plan.to);
  return { ...safe, remaining: range.missing.length, completed: plan.planned - range.missing.length, pending: [...range.missing].reverse(), range };
}
