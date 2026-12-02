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

export function createWorkspaceSession({ storage, transport, sessionId = "default", canApplyRemote = () => true, onChange = () => {}, onStatus = () => {}, debounceMs = 600, retryMs = 3000, deferMs = 250 }) {
  const data = emptyWorkspace();
  let uid = null, generation = 0, timer, unsubscribe, inFlight, edit = 0, envelope, ready = false, status = "local";
  let recoveryTimer, deferredTimer, deferredRemote, watchEpoch = 0, watching = false;
  let memoryDraft;
  let retryDelay = retryMs;
  const emit = (next, error = null) => {
    if (memoryDraft && next !== "unsaved") memoryDraft.previousStatus = next;
    status = memoryDraft ? "unsaved" : next;
    onStatus({ status, uid, pending: Boolean(memoryDraft || envelope?.pending), error });
  };
  const replace = payload => { Object.keys(data).forEach(key => delete data[key]); Object.assign(data, normalizeWorkspace(payload)); onChange(data); };
  const pendingKey = owner => `${workspaceKey(owner)}:pending:${sessionId}`;
  const persist = (next = envelope) => {
    try {
      if (uid && next.pending) storage.setItem(pendingKey(uid), JSON.stringify(next));
      else {
        storage.setItem(workspaceKey(uid), JSON.stringify(next));
        if (uid) storage.removeItem(pendingKey(uid));
      }
    } catch {
      const error = new Error("Não foi possível atualizar a cópia recuperável neste navegador. Exporte seus dados e confira o armazenamento antes de tentar novamente.");
      error.code = "workspace/storage-error"; throw error;
    }
  };
  const schedule = (delay = debounceMs) => {
    clearTimeout(timer);
    if (!memoryDraft && uid && envelope?.pending && !["conflict", "error"].includes(status)) timer = setTimeout(() => { void flush(); }, delay);
  };
  function clearRecovery() { clearTimeout(recoveryTimer); recoveryTimer = undefined; }
  function scheduleRecovery() {
    if (memoryDraft || recoveryTimer !== undefined || !uid || ["conflict", "error"].includes(status)) return;
    const token = generation;
    recoveryTimer = setTimeout(() => {
      recoveryTimer = undefined;
      if (token !== generation || !ready || ["conflict", "error"].includes(status)) return;
      if (envelope?.pending) void flush(); else void refresh();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  }
  function reportFailure(error) {
    clearTimeout(timer);
    if (error.code === "workspace/conflict") { clearRecovery(); emit("conflict", error); }
    else if (["permission-denied", "unauthenticated", "invalid-argument", "workspace/session-changed", "workspace/storage-error"].includes(error.code)) {
      if (deferredRemote) deferredRemote.options.allowRetry = false;
      clearRecovery(); emit("error", error);
    }
    else { emit("offline", error); scheduleRecovery(); }
  }
  function stopWatch() {
    watchEpoch++; watching = false;
    const stop = unsubscribe; unsubscribe = undefined; stop?.();
  }
  function ensureWatch() {
    if (memoryDraft || watching || !transport.watch || !uid || !ready || status === "error") return;
    const token = generation, epoch = ++watchEpoch, owner = uid;
    watching = true;
    try {
      const stop = transport.watch(owner, remote => {
        if (token !== generation || epoch !== watchEpoch) return;
        try { receiveRemote(remote); } catch (error) { emit("error", error); }
      }, error => {
        if (token !== generation || epoch !== watchEpoch) return;
        stopWatch(); reportFailure(error);
      });
      if (token === generation && epoch === watchEpoch) unsubscribe = stop;
      else stop?.();
    } catch (error) {
      if (token === generation && epoch === watchEpoch) { stopWatch(); reportFailure(error); }
    }
  }
  function revisionOf(remote) {
    const revision = remote?.revision ?? 0;
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Revisão remota inválida; a carteira local foi preservada.");
    return revision;
  }
  function scheduleDeferred() {
    if (memoryDraft || deferredTimer !== undefined || !deferredRemote || !uid) return;
    const token = generation;
    deferredTimer = setTimeout(() => {
      deferredTimer = undefined;
      if (token === generation) drainDeferred();
    }, deferMs);
  }
  function drainDeferred() {
    if (memoryDraft || !deferredRemote || !ready) return;
    if (status === "error" && !deferredRemote.options.allowRetry) return;
    if (inFlight || !canApplyRemote()) { scheduleDeferred(); return; }
    const next = deferredRemote; deferredRemote = undefined;
    try { acceptRemote(next.value, next.options); ensureWatch(); } catch (error) { emit("error", error); }
  }
  function receiveRemote(remote, options = {}) {
    const revision = revisionOf(remote);
    if (revision < envelope.revision) {
      if (status === "loading") emit("error", new Error("A versão remota é anterior à última revisão confirmada. A cópia local foi preservada."));
      return;
    }
    if (memoryDraft || inFlight || (status === "error" && !options.allowRetry) || (!options.discardPending && !canApplyRemote())) {
      if (!deferredRemote || revision >= revisionOf(deferredRemote.value)) deferredRemote = { value: structuredClone(remote), options };
      scheduleDeferred();
    } else acceptRemote(remote, options);
  }
  function read(owner) {
    const raw = (owner && storage.getItem(pendingKey(owner))) || storage.getItem(workspaceKey(owner));
    if (!raw) return { owner, revision: 0, pending: false, payload: emptyWorkspace() };
    const saved = JSON.parse(raw);
    if (saved.owner !== owner || !Number.isSafeInteger(saved.revision) || saved.revision < 0) throw new Error("Cache incompatível. Exporte os dados antes de recuperar a carteira.");
    return { ...saved, payload: normalizeWorkspace(saved.payload) };
  }
  function adopt(remote) {
    const next = { owner: uid, revision: revisionOf(remote), pending: false, payload: normalizeWorkspace(remote?.payload || emptyWorkspace()) };
    persist(next); envelope = next;
    replace(envelope.payload);
  }
  function acceptRemote(remote, { force = false, allowRetry = false, discardPending = false } = {}) {
    const revision = revisionOf(remote);
    if (revision < envelope.revision) return;
    if (discardPending) { adopt(remote); emit("synced"); return; }
    if (envelope.pending) {
      if (revision !== envelope.revision) emit("conflict", new Error("A carteira foi alterada em outro dispositivo. Exporte suas alterações antes de carregar a versão da nuvem."));
      else if (status !== "conflict" && (status !== "error" || allowRetry)) {
        if (status === "error") persist();
        emit("pending"); schedule(0);
      }
    } else if (force || revision > envelope.revision || (allowRetry && status === "error")) { adopt(remote); emit("synced"); }
    else if (["loading", "offline"].includes(status) || allowRetry) emit("synced");
  }
  async function start(owner = null) {
    const token = ++generation;
    clearTimeout(timer); clearRecovery(); clearTimeout(deferredTimer); deferredTimer = undefined; deferredRemote = undefined;
    stopWatch(); inFlight = undefined; ready = false; memoryDraft = undefined;
    uid = owner; edit = 0; retryDelay = retryMs;
    // Limpa a memória antes de qualquer leitura ou espera de rede.
    replace(emptyWorkspace());
    try { envelope = read(uid); replace(envelope.payload); }
    catch (error) { envelope = null; emit("error", error); return; }
    if (!uid) { ready = true; emit("local"); return; }
    emit("loading");
    let loaded = false;
    try {
      const remote = await transport.load(uid);
      if (token !== generation) return;
      receiveRemote(remote, { force: true }); loaded = true;
    } catch (error) {
      if (token !== generation) return;
      reportFailure(error);
    } finally {
      if (token === generation) { ready = true; if (loaded) ensureWatch(); drainDeferred(); }
    }
  }
  function save(payload = data) {
    if (!ready || !envelope) throw new Error("Aguarde o carregamento da conta antes de salvar.");
    if (status === "conflict") throw new Error("Resolva o conflito de sincronização antes de editar a carteira.");
    const next = { ...envelope, payload: normalizeWorkspace(payload), pending: Boolean(uid), savedAt: new Date().toISOString() };
    // Se o disco estiver cheio, não anunciamos sucesso nem enviamos uma cópia não recuperável.
    try { persist(next); }
    catch (error) {
      memoryDraft = { payload: next.payload, savedAt: next.savedAt, previousStatus: memoryDraft?.previousStatus || status };
      clearTimeout(timer); clearRecovery(); clearTimeout(deferredTimer); deferredTimer = undefined;
      emit("unsaved", error); throw error;
    }
    envelope = next; edit++; memoryDraft = undefined;
    if (uid) { emit("pending"); schedule(); } else emit("local");
    scheduleDeferred();
  }
  function retrySave() {
    if (!memoryDraft) return;
    const payload = memoryDraft.payload;
    save(payload); replace(payload);
  }
  // Usado apenas por operações que revertem integralmente uma tentativa falha.
  function rollbackMemoryDraft(payload = envelope.payload) {
    if (!memoryDraft) return;
    const previousStatus = memoryDraft.previousStatus;
    memoryDraft = undefined;
    replace(payload); emit(previousStatus);
    if (envelope.pending && previousStatus === "pending") schedule();
    if (previousStatus === "offline") scheduleRecovery();
    ensureWatch(); scheduleDeferred();
  }
  async function flush() {
    clearTimeout(timer);
    if (memoryDraft || !uid || !ready || !envelope?.pending || ["conflict", "error"].includes(status)) return;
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
        persist(); clearRecovery(); retryDelay = retryMs;
        emit(envelope.pending ? "pending" : "synced");
      } catch (error) {
        if (token !== generation) return;
        reportFailure(error);
      } finally {
        if (token === generation) {
          inFlight = undefined;
          drainDeferred();
          if (token === generation) {
            if (status !== "offline") ensureWatch();
            if (envelope.pending && status === "pending") schedule();
          }
        }
      }
    })();
    inFlight = operation;
    return operation;
  }
  async function refresh({ discardPending = false } = {}) {
    if (memoryDraft || !uid || !ready || !envelope || inFlight) return;
    const token = generation, version = edit;
    try {
      const remote = await transport.load(uid);
      if (token !== generation) return;
      if (discardPending && (inFlight || edit !== version)) return;
      clearRecovery(); retryDelay = retryMs;
      if (deferredRemote) deferredRemote.options.allowRetry = true;
      receiveRemote(remote, { allowRetry: true, discardPending });
      ensureWatch(); drainDeferred();
    } catch (error) { if (token === generation) reportFailure(error); }
  }
  function close() { ++generation; ready = false; clearTimeout(timer); clearRecovery(); clearTimeout(deferredTimer); deferredTimer = undefined; deferredRemote = undefined; stopWatch(); }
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
  return { data, start, save, retrySave, rollbackMemoryDraft, flush, refresh, close, pendingDrafts, get sessionVersion() { return generation; }, get uid() { return uid; }, get ready() { return ready; }, get status() { return status; }, get hasUnpersistedChanges() { return Boolean(memoryDraft); }, snapshot: () => structuredClone(memoryDraft ? { ...envelope, payload: memoryDraft.payload, pending: true, memoryOnly: true, savedAt: memoryDraft.savedAt } : envelope) };
}
