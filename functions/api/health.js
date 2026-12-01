// Liveness da função. Não comprova acesso ao Firebase nem configuração de IA.
export function onRequestGet() {
  return new Response(JSON.stringify({ status: "ok", service: "marcaflow-api" }), { headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
