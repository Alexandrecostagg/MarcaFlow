import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getFirestore, connectFirestoreEmulator, doc, getDocFromServer } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";
import { selectFirebaseRuntime } from "./firebase-runtime.js?v=2026.12.01";
import { portalId } from "./portal.js?v=2026.12.01";
import { escapeHtml } from "./utils.js?v=2026.12.01";

const content = document.getElementById("content");
async function loadPortal() {
  try {
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    const id = await portalId(token);
    const runtime = selectFirebaseRuntime(new URL(location.href));
    const db = getFirestore(initializeApp(runtime.config));
    if (runtime.emulator) connectFirestoreEmulator(db, "127.0.0.1", 8088);
    const snapshot = await getDocFromServer(doc(db, "client_portals", id));
    if (!snapshot.exists()) throw new Error("Link indisponível.");
    const { payload, createdAt, expiresAt } = snapshot.data();
    if (expiresAt.toMillis() <= Date.now()) throw new Error("Link expirado.");
    content.className = "";
    content.innerHTML = `<section class="card"><h2>${escapeHtml(payload.clientName)}</h2><p>Cópia do acompanhamento compartilhada pelo escritório.</p></section>${payload.processes.map(process => `<article class="card"><h3>${escapeHtml(process.brand)}</h3><p>Processo: ${escapeHtml(process.number || "Pré-depósito")} · Classes: ${escapeHtml(process.classes)}</p><div class="info-grid"><p>Status: ${escapeHtml(process.status)}</p><p>Etapa: ${escapeHtml(process.flowStage)}</p><p>Próxima ação: ${escapeHtml(process.nextAction)}</p><p>Prazo informado: ${escapeHtml(process.legalDeadline || "Não informado")}</p></div></article>`).join("") || '<p class="card">Nenhum processo compartilhado.</p>'}`;
    document.getElementById("update-time").textContent = `Compartilhado em ${createdAt.toDate().toLocaleString("pt-BR")}. Válido até ${expiresAt.toDate().toLocaleString("pt-BR")}.`;
  } catch {
    content.textContent = "Link inválido, expirado, revogado ou indisponível. Solicite um novo link ao escritório.";
  }
}
void loadPortal();
