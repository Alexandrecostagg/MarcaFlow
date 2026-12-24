import { resolveBackendBaseUrl } from './firebase-auth.js';

// Disponibilidade do catálogo e atualização da RPI são verificações distintas.
// Duas horas dão margem a quatro execuções, sem ocultar um alarme interrompido.
export function inpiSyncHealthy(health, now = Date.now()) {
  const scheduler = health?.scheduler;
  if (!scheduler?.enabled) return true;
  const last = Date.parse(scheduler.lastSuccessAt || '');
  return !scheduler.lastError && Number.isFinite(last) && now - last >= -60000 && now - last <= 7200000;
}

// O binding chama um Worker privado; URLs HTTPS continuam disponíveis para
// instalações que já hospedem o índice externamente.
export function inpiBackend(env = {}) {
  const bound = typeof env.INPI_INDEX?.fetch === 'function';
  const baseUrl = bound ? 'https://marcaflow-inpi.internal' : resolveBackendBaseUrl(env.INPI_INDEX_URL);
  const token = typeof env.INPI_SERVICE_TOKEN === 'string' ? env.INPI_SERVICE_TOKEN.trim() : '';
  return {
    configured: Boolean(baseUrl),
    ready: Boolean(baseUrl && token),
    async fetch(path, options = {}) {
      if (!baseUrl || !token) throw new Error('Índice INPI ou autenticação do serviço não configurados.');
      if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Rota INPI inválida.');
      const headers = new Headers(options.headers);
      headers.set('authorization', `Bearer ${token}`);
      headers.set('accept', 'application/json');
      const init = { ...options, headers: Object.fromEntries(headers), redirect: 'error' };
      return bound ? env.INPI_INDEX.fetch(baseUrl + path, init) : fetch(baseUrl + path, init);
    }
  };
}
