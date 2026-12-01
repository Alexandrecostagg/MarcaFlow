export function createPortalToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
}
export async function portalId(token) {
  if (!/^[a-f0-9]{64}$/.test(token || "")) throw new Error("Link inválido ou da versão anterior. Solicite um novo link.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), byte => byte.toString(16).padStart(2, "0")).join("");
}
export function buildPortalPayload(workspace, clientId) {
  const client = workspace.clients.find(item => item.id === clientId);
  if (!client) throw new Error("Cliente não encontrado.");
  const processes = workspace.processes.filter(item => item.clientId === clientId);
  if (processes.length > 100) throw new Error("O portal aceita até 100 processos por link.");
  const fields = ["brand", "number", "classes", "flowStage", "status", "nextAction", "internalDeadline", "legalDeadline", "lastRpi", "lastPublicationDate"];
  return { clientName: String(client.name).slice(0, 200), processes: processes.map(item => Object.fromEntries(fields.map(key => [key, String(item[key] || "").slice(0, 500)]))) };
}
