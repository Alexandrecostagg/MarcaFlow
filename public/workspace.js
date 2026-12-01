// Persistência e sincronização independentes do SDK: o cache nunca muda de dono.
export const STORAGE_KEY = "marcaflow-v2";
export const COLLECTIONS = ["clients", "processes", "documents", "movements", "imports", "diagnoses", "availabilityChecks"];
export const FINANCIAL_COLLECTIONS = ["honorarios", "faturas", "grus", "expenses"];

export function emptyWorkspace() {
  return { ...Object.fromEntries(COLLECTIONS.map(key => [key, []])), financial: Object.fromEntries(FINANCIAL_COLLECTIONS.map(key => [key, []])) };
}

export function normalizeWorkspace(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Workspace inválido.");
  const output = emptyWorkspace();
  if (input.financial !== undefined && (!input.financial || typeof input.financial !== "object" || Array.isArray(input.financial))) throw new Error("Financeiro inválido.");
  for (const key of COLLECTIONS) {
    if (input[key] !== undefined && !Array.isArray(input[key])) throw new Error(`Coleção inválida: ${key}.`);
    output[key] = input[key] || [];
    if (output[key].length > 5000 || output[key].some(item => !item || typeof item !== "object" || Array.isArray(item))) throw new Error(`Registros inválidos em ${key}.`);
  }
  for (const key of FINANCIAL_COLLECTIONS) {
    const entries = input.financial?.[key] || [];
    if (!Array.isArray(entries) || entries.length > 5000 || entries.some(item => !item || typeof item !== "object" || Array.isArray(item))) throw new Error(`Financeiro inválido: ${key}.`);
    output.financial[key] = entries;
  }
  if (input.alertConfig) output.alertConfig = input.alertConfig;
  const json = JSON.stringify(output);
  if (new TextEncoder().encode(json).length > 900000) throw new Error("Carteira excede o limite de 900 KB. Exporte um backup antes de continuar.");
  return JSON.parse(json);
}

export function workspaceKey(uid) { return `${STORAGE_KEY}:${uid ? `user:${encodeURIComponent(uid)}` : "local"}`; }

export function createWorkspaceSession({ storage, transport, sessionId = "default", canApplyRemote = () => true, onChange = () => {}, onStatus = () => {}, debounceMs = 600, retryMs = 3000 }) {
  const data = emptyWorkspace();
  let uid = null, generation = 0, timer, unsubscribe, inFlight, edit = 0, envelope, ready = false, status = "local";
  let retryDelay = retryMs;
  const emit = (next, error = null) => { status = next; onStatus({ status, uid, pending: Boolean(envelope?.pending), error }); };
  const replace = payload => { Object.keys(data).forEach(key => delete data[key]); Object.assign(data, normalizeWorkspace(payload)); onChange(data); };
  const pendingKey = owner => `${workspaceKey(owner)}:pending:${sessionId}`;
  const persist = () => {
    if (uid && envelope.pending) storage.setItem(pendingKey(uid), JSON.stringify(envelope));
    else {
      storage.setItem(workspaceKey(uid), JSON.stringify(envelope));
      if (uid) storage.removeItem(pendingKey(uid));
    }
  };
  const schedule = (delay = debounceMs) => {
    clearTimeout(timer);
    if (uid && envelope?.pending && status !== "conflict") timer = setTimeout(() => { void flush(); }, delay);
  };
  function read(owner) {
    const raw = (owner && storage.getItem(pendingKey(owner))) || storage.getItem(workspaceKey(owner));
    if (!raw) return { owner, revision: 0, pending: false, payload: emptyWorkspace() };
    const saved = JSON.parse(raw);
    if (saved.owner !== owner || !Number.isSafeInteger(saved.revision) || saved.revision < 0) throw new Error("Cache incompatível. Exporte os dados antes de recuperar a carteira.");
    return { ...saved, payload: normalizeWorkspace(saved.payload) };
  }
  function adopt(remote) {
    envelope = { owner: uid, revision: remote?.revision || 0, pending: false, payload: normalizeWorkspace(remote?.payload || emptyWorkspace()) };
    persist();
    replace(envelope.payload);
  }
  function acceptRemote(remote) {
    const revision = remote?.revision || 0;
    if (envelope.pending) {
      if (revision !== envelope.revision) emit("conflict", new Error("A carteira foi alterada em outro dispositivo. Exporte suas alterações antes de carregar a versão da nuvem."));
      else { emit("pending"); schedule(0); }
    } else { adopt(remote); emit("synced"); }
  }
  async function start(owner = null) {
    const token = ++generation;
    clearTimeout(timer); unsubscribe?.(); unsubscribe = undefined; inFlight = undefined; ready = false;
    uid = owner; edit = 0; retryDelay = retryMs;
    // Limpa a memória antes de qualquer leitura ou espera de rede.
    replace(emptyWorkspace());
    try { envelope = read(uid); replace(envelope.payload); }
    catch (error) { envelope = null; emit("error", error); return; }
    if (!uid) { ready = true; emit("local"); return; }
    emit("loading");
    try {
      const remote = await transport.load(uid);
      if (token !== generation) return;
      acceptRemote(remote);
      unsubscribe = transport.watch?.(uid, remote => {
        if (token !== generation || inFlight || envelope.pending || !canApplyRemote()) return;
        try { if ((remote?.revision || 0) !== envelope.revision) acceptRemote(remote); }
        catch (error) { emit("error", error); }
      }, error => { if (token === generation) emit("offline", error); });
    } catch (error) {
      if (token !== generation) return;
      emit("offline", error);
      schedule(retryDelay);
    } finally { if (token === generation) ready = true; }
  }
  function save(payload = data) {
    if (!ready || !envelope) throw new Error("Aguarde o carregamento da conta antes de salvar.");
    if (status === "conflict") throw new Error("Resolva o conflito de sincronização antes de editar a carteira.");
    const next = { ...envelope, payload: normalizeWorkspace(payload), pending: Boolean(uid), savedAt: new Date().toISOString() };
    // Se o disco estiver cheio, não anunciamos sucesso nem enviamos uma cópia não recuperável.
    storage.setItem(uid ? pendingKey(uid) : workspaceKey(uid), JSON.stringify(next));
    envelope = next; edit++;
    if (uid) { emit("pending"); schedule(); } else emit("local");
  }
  async function flush() {
    clearTimeout(timer);
    if (!uid || !ready || !envelope?.pending || status === "conflict") return;
    if (inFlight) return inFlight;
    const token = generation, owner = uid, version = edit;
    const payload = structuredClone(envelope.payload), expectedRevision = envelope.revision;
    emit("saving");
    const operation = (async () => {
      try {
        const revision = await transport.save(owner, payload, expectedRevision);
        if (token !== generation) return;
        envelope.revision = revision;
        envelope.pending = edit !== version;
        persist(); retryDelay = retryMs;
        emit(envelope.pending ? "pending" : "synced");
      } catch (error) {
        if (token !== generation) return;
        if (error.code === "workspace/conflict") emit("conflict", error);
        else if (["permission-denied", "unauthenticated", "invalid-argument", "workspace/session-changed"].includes(error.code)) emit("error", error);
        else { emit("offline", error); retryDelay = Math.min(retryDelay * 2, 30000); }
      } finally {
        if (token === generation) {
          inFlight = undefined;
          if (envelope.pending && ["pending", "offline"].includes(status)) schedule(status === "offline" ? retryDelay : debounceMs);
        }
      }
    })();
    inFlight = operation;
    return operation;
  }
  async function refresh({ discardPending = false } = {}) {
    if (!uid || inFlight || (!discardPending && !canApplyRemote())) return;
    const token = generation;
    try {
      const remote = await transport.load(uid);
      if (token !== generation) return;
      if (discardPending) { adopt(remote); emit("synced"); }
      else acceptRemote(remote);
    } catch (error) { if (token === generation) emit("offline", error); }
  }
  function close() { ++generation; clearTimeout(timer); unsubscribe?.(); }
  function pendingDrafts() {
    if (!uid) return [];
    const drafts = [];
    for (let index = 0; index < (storage.length || 0); index++) {
      const id = storage.key(index);
      if (!id?.startsWith(`${workspaceKey(uid)}:pending:`) || id === pendingKey(uid)) continue;
      try {
        const draft = JSON.parse(storage.getItem(id));
        if (draft.owner === uid && draft.pending) drafts.push({ id, savedAt: draft.savedAt || "", payload: normalizeWorkspace(draft.payload) });
      } catch { /* Preservar arquivos corrompidos para recuperação manual. */ }
    }
    return drafts.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }
  return { data, start, save, flush, refresh, close, pendingDrafts, get uid() { return uid; }, get ready() { return ready; }, get status() { return status; }, snapshot: () => structuredClone(envelope) };
}
