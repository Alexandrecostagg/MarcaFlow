const MAX_BYTES = 524288;
const reply = (error, status) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

async function limitedBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) throw new RangeError();
  if (!request.body) return null;
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new RangeError(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}

export default {
  async fetch(request, env) {
    if (!/^Bearer \S+$/i.test(request.headers.get('authorization') || '')) return reply('Autenticação do serviço obrigatória.', 401);
    const url = new URL(request.url);
    const get = /^\/(health|ready|search|process\/\d{1,20})$/.test(url.pathname);
    const post = /^\/(rpi\/sync|portfolio\/analyze)$/.test(url.pathname);
    if (!get && !post) return reply('Rota não encontrada.', 404);
    if ((get && request.method !== 'GET') || (post && request.method !== 'POST')) return reply('Método não permitido.', 405);
    if (typeof env.INPI_ORIGIN?.fetch !== 'function') return reply('Conexão privada INPI não configurada.', 503);
    let body;
    try { body = post ? await limitedBody(request) : undefined; }
    catch { return reply('Payload acima do limite permitido.', 413); }
    const headers = { accept: 'application/json', authorization: request.headers.get('authorization') };
    if (post) headers['content-type'] = 'application/json';
    try {
      // O destino real é fixado pelo VPC Service em 127.0.0.1:8080.
      // O corpo nunca contém instruções de rede e os demais headers não seguem.
      const response = await env.INPI_ORIGIN.fetch(`http://marcaflow-inpi.internal${url.pathname}${url.search}`, {
        method: request.method, headers, body, redirect: 'error', signal: AbortSignal.timeout(30000)
      });
      if (response.status >= 300 && response.status < 400) return reply('Resposta inesperada do serviço INPI.', 502);
      if (response.status >= 500) return reply('Índice INPI temporariamente indisponível.', 503);
      return new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    } catch { return reply('Índice INPI temporariamente indisponível.', 503); }
  }
};
