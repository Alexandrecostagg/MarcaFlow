import { data, save, setData, iso, workspaceSession, workspaceKey } from "./store.js?v=2026.12.01";
import { normalizeWorkspace } from "./workspace.js?v=2026.12.01";
import { downloadJson, escapeHtml, validateJsonPayload } from "./utils.js?v=2026.12.01";

const KEEP_COPIES = 7;
const prefix = () => `${workspaceKey(workspaceSession.uid)}:backup:`;
const Backup = {
  init() {
    this.checkAndBackup();
    // O intervalo só cria cópias quando o workspace está carregado.
    this.timer = setInterval(() => this.checkAndBackup(), 60000);
  },
  checkAndBackup() {
    if (!workspaceSession.ready) return;
    const latest = this.listBackups()[0];
    if (!latest || latest.date !== iso()) this.manualBackup();
  },
  snapshot() { return normalizeWorkspace(data); },
  manualBackup(reason = "diário") {
    try {
      if (!workspaceSession.ready) return false;
      const key = `${prefix()}${Date.now()}`;
      const backup = { format: "marcaflow-backup", version: 2, owner: workspaceSession.uid, timestamp: new Date().toISOString(), date: iso(), reason, workspace: this.snapshot() };
      localStorage.setItem(key, JSON.stringify(backup));
      // Só aplicar retenção após comprovar a nova cópia no armazenamento.
      normalizeWorkspace(JSON.parse(localStorage.getItem(key)).workspace);
      this.listBackups().slice(KEEP_COPIES).forEach(copy => localStorage.removeItem(copy.id));
      return true;
    } catch (error) { this.notifyError(error); return false; }
  },
  importWorkspace(text, { confirmRestore = () => confirm("Substituir a carteira desta conta por este backup? A carteira atual será preservada em uma cópia local.") } = {}) {
    if (workspaceSession.hasUnpersistedChanges) throw new Error("Salve novamente ou exporte as alterações em memória antes de restaurar outra carteira.");
    const parsed = validateJsonPayload(text);
    const source = parsed?.format === "marcaflow-backup" || parsed?.workspace ? parsed.workspace : parsed;
    if (!source || !["clients", "processes", "documents", "financial"].some(key => key in source)) throw new Error("Backup inválido: coleções não encontradas.");
    const restored = normalizeWorkspace(source);
    if (!confirmRestore()) return false;
    if (!this.manualBackup("antes da restauração")) throw new Error("Não foi possível preservar a carteira atual. Exporte os dados antes de restaurar.");
    const previous = this.snapshot();
    try { setData(restored); save(); }
    catch (error) { setData(previous); workspaceSession.rollbackMemoryDraft(previous); throw error; }
    return true;
  },
  restoreBackup(id) {
    if (!id.startsWith(prefix())) throw new Error("Este backup não pertence à conta atual.");
    const raw = localStorage.getItem(id);
    if (!raw) throw new Error("Backup não encontrado.");
    return this.importWorkspace(raw);
  },
  listBackups() {
    const backups = [];
    for (let index = 0; index < localStorage.length; index++) {
      const id = localStorage.key(index);
      if (!id?.startsWith(prefix())) continue;
      try {
        const backup = JSON.parse(localStorage.getItem(id));
        normalizeWorkspace(backup.workspace);
        backups.push({ ...backup, id });
      } catch { /* Uma cópia inválida não participa da retenção de cópias válidas. */ }
    }
    return backups.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  },
  exportWorkspace() {
    downloadJson({ format: "marcaflow-backup", version: 2, timestamp: new Date().toISOString(), workspace: this.snapshot() }, `marcaflow-backup-${iso()}.json`);
  },
  exportBackup() { this.exportWorkspace(); },
  notifyError(error) {
    const notification = document.createElement("div");
    notification.className = "backup-notification error";
    notification.setAttribute("role", "alert");
    notification.innerHTML = `<strong>Não foi possível criar a cópia local</strong><p>${escapeHtml(error.message)}</p><p>Exporte os dados para guardar uma cópia fora do navegador.</p>`;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 8000);
  }
};
export default Backup;
