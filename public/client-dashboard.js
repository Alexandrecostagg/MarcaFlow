/**
 * MarcaFlow - Portal de acompanhamento do cliente (links de 24h)
 */

import { data, save, workspaceSession } from "./store.js?v=2026.12.01";
import { buildPortalPayload } from "./portal.js?v=2026.12.01";

/**
 * Gera link público de leitura (validade de 24h) para os processos do cliente.
 */
async function generateClientLink(clientId) {
  if (!window.marcaFlowCloud) throw new Error("A sincronização está indisponível.");
  const uid = workspaceSession.uid;
  const payload = buildPortalPayload(data, clientId);
  const { id, token } = await window.marcaFlowCloud.createClientPortal(payload);
  if (workspaceSession.uid !== uid) throw new Error("A conta mudou durante o compartilhamento. Gere o link novamente na conta correta.");
  const owner = data.clients.find(item => item.id === clientId);
  owner.portalIds ||= [];
  owner.portalIds.push(id);
  try { save(); }
  catch (error) {
    owner.portalIds = owner.portalIds.filter(portal => portal !== id);
    // A tentativa recuperável não deve conter o portal que será revogado.
    if (error.code === "workspace/storage-error") {
      try { workspaceSession.save(data); }
      catch (retryError) { if (retryError.code !== "workspace/storage-error") throw retryError; }
    }
    await window.marcaFlowCloud.revokeClientPortal(id);
    throw error;
  }
  const baseUrl = window.location.origin;
  return `${baseUrl}/client-dashboard.html${window.marcaFlowCloud.emulator ? "?emulator=1" : ""}#token=${token}`;
}

/**
 * Revoga todos os links de acompanhamento registrados no cliente.
 */
async function revokeClientLinks(clientId) {
  const uid = workspaceSession.uid;
  const owner = data.clients.find(item => item.id === clientId);
  for (const id of owner?.portalIds || []) await window.marcaFlowCloud.revokeClientPortal(id);
  if (workspaceSession.uid !== uid) throw new Error("A conta mudou durante a revogação.");
  if (owner) { owner.portalIds = []; save(); }
}

window.generateClientLink = generateClientLink;

export { revokeClientLinks, generateClientLink };
