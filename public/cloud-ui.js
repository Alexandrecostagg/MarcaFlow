import {loadWatchCount,prepareWatchLink} from './rpi-center.js';
import { data, ensureCollections, iso, workspaceSession, legacyWorkspace } from "./store.js?v=2026.12.01";
import { V2_RECOMMENDED_BYTES } from "./workspace.js?v=2026.12.01";
import { escapeHtml, openModal, closeModal, guardWorkspaceAction, downloadJson } from "./utils.js?v=2026.12.01";
import { importPortfolio, importMonitorReportJson, importRpiXml, syncWithOwnRpiService } from "./imports.js?v=2026.12.01";
import Backup from "./backup.js?v=2026.12.01";
import { appState, resetAccountUiState } from "./app-state.js?v=2026.12.01";

const CLOUD_STATUS_LABELS = {
  local: "Modo local",
  loading: "Carregando conta…",
  pending: "Alterações pendentes",
  saving: "Salvando…",
  synced: "Sincronizado",
  offline: "Sem sincronização",
  conflict: "Conflito de versões",
  error: "Verificar sincronização",
  unsaved: "Não salvo"
};

const CLOUD_STATUS_MESSAGES = {
  loading: "Carregando os dados desta conta. Aguarde para editar.",
  pending: "Alterações salvas neste navegador, aguardando confirmação da nuvem.",
  saving: "Enviando alterações para a nuvem…",
  offline: "A sincronização está indisponível. As alterações locais serão reenviadas quando a conexão voltar.",
  conflict: "Outra sessão alterou esta carteira. Exporte suas alterações antes de carregar a versão da nuvem.",
  error: "Não foi possível salvar com segurança. Exporte os dados e verifique o acesso ou o espaço do navegador.",
  unsaved: "As últimas alterações estão apenas na memória desta página. Exporte os dados antes de fechar, recarregar ou sair. Libere espaço e tente salvar novamente."
};

/** Atualiza o indicador de sincronização, avisos de conflito e bloqueio preventivo da interface. */
export function updateCloudUi() {
  const label = document.getElementById("cloud-auth-label");
  const dot = document.querySelector(".cloud-dot");
  if (!label || !dot) return;
  const status = workspaceSession.status;
  label.textContent = CLOUD_STATUS_LABELS[status] || "Modo local";
  dot.classList.toggle("online", status === "synced");
  document.getElementById("cloud-auth-button").setAttribute("aria-label", appState.cloudUser ? "Sair da conta" : "Entrar para sincronizar dados");
  const locked = ["loading", "conflict", "error", "unsaved"].includes(status);
  document.getElementById("app-view").inert = locked;
  document.getElementById("open-process-modal").disabled = locked;
  document.getElementById("restore-data").disabled = locked;
  const notice = document.getElementById("sync-notice");
  notice.hidden = !["loading", "pending", "saving", "offline", "conflict", "error", "unsaved"].includes(status);
  document.getElementById("sync-message").textContent = CLOUD_STATUS_MESSAGES[status] || "";
  document.getElementById("use-cloud-version").hidden = status !== "conflict";
  const retryButton = document.getElementById("retry-sync");
  retryButton.hidden = (!appState.cloudUser && status !== "unsaved") || ["loading", "saving"].includes(status);
  retryButton.textContent = status === "unsaved" ? "Tentar salvar novamente" : "Tentar sincronizar";
  retryButton.setAttribute("aria-label", retryButton.textContent);
  document.getElementById("legacy-data-notice").hidden = !localStorage.getItem("marcaflow-v1");
  const drafts = workspaceSession.pendingDrafts();
  document.getElementById("pending-drafts-notice").hidden = drafts.length === 0;
  document.getElementById("pending-draft-select").innerHTML = drafts.map(draft => `<option value="${escapeHtml(draft.id)}">${escapeHtml(draft.savedAt || "Sem data")} — ${draft.payload.processes.length} processo(s)</option>`).join("");
  const migrationNotice = document.getElementById("v2-migration-notice");
  if (migrationNotice) {
    const showMigration = Boolean(appState.cloudUser && workspaceSession.ready && workspaceSession.schemaVersion !== 2 && workspaceSession.workspaceBytes >= V2_RECOMMENDED_BYTES);
    migrationNotice.hidden = !showMigration;
    const migrateBtn = document.getElementById("migrate-v2-button");
    if (migrateBtn) migrateBtn.disabled = status !== "synced" || workspaceSession.hasUnpersistedChanges;
  }
}

/** Limpa os formulários abertos e carrega a sessão correspondente à conta informada. */
export async function changeAccount(user, onRender = () => window.render?.()) {
  resetAccountUiState(user);
  prepareWatchLink();
  document.getElementById("global-search").value = "";
  document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
  document.querySelectorAll("dialog form").forEach(form => form.reset());
  await workspaceSession.start(user?.uid || null);
  if (workspaceSession.ready) Backup.checkAndBackup();
  updateCloudUi();
  if (user?.uid && workspaceSession.ready) {
    void loadWatchCount(user);
    void syncWithOwnRpiService({ automatic: true, onRender });
  }
}

function bindWorkspaceImport(id, importFile, errorMessage) {
  const input = document.getElementById(id);
  let selection = 0;
  input.addEventListener("change", async () => {
    const selected = ++selection;
    const file = input.files[0];
    if (!file) return;
    const version = workspaceSession.sessionVersion;
    const sessionChanged = () => version !== workspaceSession.sessionVersion || !workspaceSession.ready;
    const notifySessionChange = () => alert("A sessão da conta mudou durante a leitura. Selecione o arquivo novamente na conta correta.");
    try {
      const text = await file.text();
      if (selected !== selection) return;
      if (sessionChanged()) { notifySessionChange(); return; }
      importFile(text, file.name);
    } catch (error) {
      if (selected !== selection) return;
      if (sessionChanged()) notifySessionChange();
      else alert(`${errorMessage}: ${error.message}`);
    } finally {
      if (selected === selection) input.value = "";
    }
  });
}

/** Registra os listeners de autenticação, sincronização, backup e importação de arquivos. */
export function bindCloudAndImportEvents({ onRender }) {
  document.getElementById("cloud-auth-button").addEventListener("click", async () => {
    if (appState.cloudUser && window.marcaFlowCloud) {
      await workspaceSession.flush();
      const message = workspaceSession.hasUnpersistedChanges
        ? "As últimas alterações estão somente na memória e serão perdidas ao sair. Exporte os dados antes de continuar. Sair mesmo assim?"
        : "Há alterações salvas apenas neste navegador. Elas continuarão disponíveis nesta conta neste dispositivo. Sair agora?";
      if (workspaceSession.snapshot()?.pending && !confirm(message)) return;
      await window.marcaFlowCloud.logout();
      return;
    }
    if (workspaceSession.hasUnpersistedChanges) {
      alert("Salve novamente ou exporte as alterações em memória antes de entrar em uma conta.");
      return;
    }
    openModal("login-modal");
  });

  document.getElementById("login-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const error = document.getElementById("login-error");
    const values = Object.fromEntries(new FormData(form));
    error.textContent = "";
    try {
      await window.marcaFlowCloud.login(values.email, values.password);
      form.reset();
      closeModal("login-modal");
    } catch (loginError) {
      console.error(loginError);
      error.textContent = "Não foi possível entrar. Confira e-mail, senha e se o acesso foi autorizado.";
    }
  });

  window.addEventListener("marcaflow:auth", async event => {
    await changeAccount(event.detail.user);
  });
  window.addEventListener("marcaflow:cloud-ready", updateCloudUi);
  window.addEventListener("marcaflow:workspace", () => { ensureCollections(); onRender(); });
  window.addEventListener("marcaflow:sync", updateCloudUi);
  window.addEventListener("marcaflow:storage-error", event => { alert(event.detail.error.message); });
  window.addEventListener("online", () => { void workspaceSession.refresh(); });
  window.addEventListener("storage", updateCloudUi);
  window.addEventListener("beforeunload", event => {
    if (workspaceSession.snapshot()?.pending) { event.preventDefault(); event.returnValue = ""; }
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void workspaceSession.refresh(); });

  document.getElementById("retry-sync").addEventListener("click", guardWorkspaceAction(async () => {
    if (workspaceSession.hasUnpersistedChanges) {
      try { workspaceSession.retrySave(); }
      catch (error) { window.dispatchEvent(new CustomEvent("marcaflow:storage-error", { detail: { error } })); throw error; }
    }
    await workspaceSession.refresh(); await workspaceSession.flush();
    onRender();
  }));

  document.getElementById("use-cloud-version").addEventListener("click", async () => {
    if (!confirm("Um backup das suas alterações será baixado. Depois, a carteira será substituída pela versão da nuvem. Continuar?")) return;
    downloadJson(data, `marcaflow-alteracoes-locais-${iso()}.json`);
    await workspaceSession.refresh({ discardPending: true });
  });

  document.getElementById("export-legacy-data").addEventListener("click", () => {
    try { downloadJson(legacyWorkspace(), `marcaflow-dados-anteriores-${iso()}.json`); }
    catch (error) { alert(`Não foi possível recuperar os dados anteriores: ${error.message}`); }
  });

  document.getElementById("export-pending-draft").addEventListener("click", () => {
    const id = document.getElementById("pending-draft-select").value;
    const draft = workspaceSession.pendingDrafts().find(item => item.id === id);
    if (draft) downloadJson({ format: "marcaflow-backup", version: 2, workspace: draft.payload }, `marcaflow-rascunho-${iso()}.json`);
  });

  document.getElementById("migrate-v2-button")?.addEventListener("click", async () => {
    if (!confirm("Uma cópia de segurança em JSON será baixada e a carteira será convertida para o formato expandido (subcoleções). Continuar?")) return;
    const button = document.getElementById("migrate-v2-button");
    button.disabled = true;
    try {
      downloadJson({ format: "marcaflow-backup", version: 2, timestamp: new Date().toISOString(), workspace: Backup.snapshot() }, `marcaflow-pre-migracao-v2-${iso()}.json`);
      await workspaceSession.migrateToV2();
      alert("Carteira migrada para o formato expandido com sucesso.");
      onRender();
    } catch (error) {
      alert(`Não foi possível concluir a migração: ${error.message}`);
    } finally {
      updateCloudUi();
    }
  });

  bindWorkspaceImport("rpi-file-input", importRpiXml, "Não foi possível importar");
  bindWorkspaceImport("monitor-report-input", importMonitorReportJson, "Não foi possível importar o relatório");
  bindWorkspaceImport("portfolio-import-input", importPortfolio, "Não foi possível importar a carteira");

  document.getElementById("export-data").addEventListener("click", () => Backup.exportWorkspace());
  document.getElementById("restore-data").addEventListener("click", () => document.getElementById("backup-restore-input").click());
  bindWorkspaceImport("backup-restore-input", text => {
    if (!Backup.importWorkspace(text)) return;
    alert("Backup restaurado com sucesso.");
    onRender();
  }, "Não foi possível restaurar");
}
