import { data, save, setData, iso, workspaceSession, workspaceKey } from "./store.js?v=2026.12.01";
import { normalizeWorkspace } from "./workspace.js?v=2026.12.01";
import { downloadJson, escapeHtml, validateJsonPayload } from "./utils.js?v=2026.12.01";
import { browserAsyncStorage, isIdbAvailable } from "./idb-storage.js?v=2026.12.01";

const KEEP_COPIES = 7;
const prefix = () => `${workspaceKey(workspaceSession.uid)}:backup:`;
const allowMulti = () => workspaceSession.isMultiDoc;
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
  snapshot() { return normalizeWorkspace(data, { allowMultiDoc: allowMulti() }); },
  manualBackup(reason = "diário") {
    try {
      if (!workspaceSession.ready) return false;
      const key = `${prefix()}${Date.now()}`;
      const allowMultiDoc = allowMulti();
      const backup = { format: "marcaflow-backup", version: 2, owner: workspaceSession.uid, timestamp: new Date().toISOString(), date: iso(), reason, workspace: this.snapshot() };
      const serialized = JSON.stringify(backup);
      if (isIdbAvailable() && (allowMultiDoc || serialized.length > 500000)) {
        const pointer = { format: "marcaflow-backup-idb", version: 2, owner: workspaceSession.uid, timestamp: backup.timestamp, date: backup.date, reason };
        localStorage.setItem(key, JSON.stringify(pointer));
        void browserAsyncStorage.set(key, backup).catch(error => this.notifyError(error));
        this.listBackups().slice(KEEP_COPIES).forEach(copy => {
          localStorage.removeItem(copy.id);
          void browserAsyncStorage.delete(copy.id).catch(() => {});
        });
        return true;
      }
      localStorage.setItem(key, serialized);
      // Só aplicar retenção após comprovar a nova cópia no armazenamento.
      normalizeWorkspace(JSON.parse(localStorage.getItem(key)).workspace, { allowMultiDoc });
      this.listBackups().slice(KEEP_COPIES).forEach(copy => localStorage.removeItem(copy.id));
      return true;
    } catch (error) { this.notifyError(error); return false; }
  },
  importWorkspace(text, { confirmRestore = () => confirm("Substituir a carteira desta conta por este backup? A carteira atual será preservada em uma cópia local.") } = {}) {
    if (workspaceSession.hasUnpersistedChanges) throw new Error("Salve novamente ou exporte as alterações em memória antes de restaurar outra carteira.");
    const allowMultiDoc = allowMulti();
    const parsed = validateJsonPayload(text, allowMultiDoc ? { maxBytes: 52428800, maxRecords: 50000 } : undefined);
    const source = parsed?.format === "marcaflow-backup" || parsed?.workspace ? parsed.workspace : parsed;
    if (!source || !["clients", "processes", "documents", "financial"].some(key => key in source)) throw new Error("Backup inválido: coleções não encontradas.");
    const restored = normalizeWorkspace(source, { allowMultiDoc });
    if (!confirmRestore()) return false;
    if (!this.manualBackup("antes da restauração")) throw new Error("Não foi possível preservar a carteira atual. Exporte os dados antes de restaurar.");
    const previous = this.snapshot();
    try { setData(restored); save(); }
    catch (error) { setData(previous); workspaceSession.rollbackMemoryDraft(previous); throw error; }
    return true;
  },
  async restoreBackup(id) {
    if (!id.startsWith(prefix())) throw new Error("Este backup não pertence à conta atual.");
    const raw = localStorage.getItem(id);
    if (!raw) throw new Error("Backup não encontrado.");
    const parsed = JSON.parse(raw);
    if (parsed?.format === "marcaflow-backup-idb") {
      if (!isIdbAvailable()) throw new Error("IndexedDB indisponível neste navegador.");
      const full = await browserAsyncStorage.get(id);
      if (!full) throw new Error("Cópia expandida não encontrada no IndexedDB.");
      return this.importWorkspace(JSON.stringify(full));
    }
    return this.importWorkspace(raw);
  },
  listBackups() {
    const backups = [];
    const allowMultiDoc = allowMulti();
    for (let index = 0; index < localStorage.length; index++) {
      const id = localStorage.key(index);
      if (!id?.startsWith(prefix())) continue;
      try {
        const backup = JSON.parse(localStorage.getItem(id));
        if (backup?.format === "marcaflow-backup-idb") {
          backups.push({ ...backup, id });
          continue;
        }
        normalizeWorkspace(backup.workspace, { allowMultiDoc });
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
