// Persistência e sincronização independentes do SDK: o cache nunca muda de dono.
export const STORAGE_KEY = "marcaflow-v2";
export const SINGLE_DOC_MAX_BYTES = 900000;
export const V2_RECOMMENDED_BYTES = 650000;
export const COLLECTIONS = ["clients", "processes", "documents", "movements", "imports", "diagnoses", "availabilityChecks"];
export const FINANCIAL_COLLECTIONS = ["honorarios", "faturas", "grus", "expenses"];
export const SUBCOLLECTIONS = [...COLLECTIONS, ...FINANCIAL_COLLECTIONS];

const encoder = new TextEncoder();
const IDB_POINTER_FORMAT = "marcaflow-idb-pointer";

export function emptyWorkspace() {
  return { ...Object.fromEntries(COLLECTIONS.map(key => [key, []])), financial: Object.fromEntries(FINANCIAL_COLLECTIONS.map(key => [key, []])) };
}

export function workspaceByteSize(input) {
  return encoder.encode(JSON.stringify(input)).length;
}

function validateRecordArray(entries, label, allowMultiDoc) {
  if (!Array.isArray(entries)) throw new Error(`Coleção inválida: ${label}.`);
  if (!allowMultiDoc && entries.length > 5000) throw new Error(`Registros inválidos em ${label}.`);
  for (const item of entries) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Registros inválidos em ${label}.`);
    if (allowMultiDoc && encoder.encode(JSON.stringify(item)).length > SINGLE_DOC_MAX_BYTES) {
      throw new Error(`Registro em ${label} excede o limite de 900 KB por documento.`);
    }
  }
  return entries;
}

export function normalizeWorkspace(input, { allowMultiDoc = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Workspace inválido.");
  const output = emptyWorkspace();
  if (input.financial !== undefined && (!input.financial || typeof input.financial !== "object" || Array.isArray(input.financial))) throw new Error("Financeiro inválido.");
  for (const key of COLLECTIONS) {
    output[key] = validateRecordArray(input[key] === undefined ? [] : input[key], key, allowMultiDoc);
  }
  for (const key of FINANCIAL_COLLECTIONS) {
    const entries = input.financial?.[key] === undefined ? [] : input.financial[key];
    output.financial[key] = validateRecordArray(entries, key, allowMultiDoc);
  }
  if (input.alertConfig) output.alertConfig = input.alertConfig;
  const json = JSON.stringify(output);
  if (!allowMultiDoc && encoder.encode(json).length > SINGLE_DOC_MAX_BYTES) {
    throw new Error("Carteira excede o limite de 900 KB. Exporte um backup antes de continuar.");
  }
  return JSON.parse(json);
}

export function workspaceKey(uid) { return `${STORAGE_KEY}:${uid ? `user:${encodeURIComponent(uid)}` : "local"}`; }

export function createWorkspaceSession({ storage, asyncStorage = null, transport, sessionId = "default", canApplyRemote = () => true, onChange = () => {}, onStatus = () => {}, debounceMs = 600, retryMs = 3000, deferMs = 250 }) {
  const data = emptyWorkspace();
  let uid = null, generation = 0, timer, unsubscribe, inFlight, edit = 0, envelope, ready = false, status = "local";
  let recoveryTimer, deferredTimer, deferredRemote, watchEpoch = 0, watching = false;
  let memoryDraft;
  let retryDelay = retryMs;
  const emit = (next, error = null) => {
    if (memoryDraft && next !== "unsaved") memoryDraft.previousStatus = next;
    status = memoryDraft ? "unsaved" : next;
    onStatus({ status, uid, pending: Boolean(memoryDraft || envelope?.pending), schemaVersion: envelope?.schemaVersion || 1, error });
  };
  const allowMultiDocFor = (targetEnvelope = envelope) => Boolean(targetEnvelope?.schemaVersion === 2 || (!uid && asyncStorage));
  const replace = (payload, allowMultiDoc = allowMultiDocFor()) => {
    const normalized = normalizeWorkspace(payload, { allowMultiDoc });
    Object.keys(data).forEach(key => delete data[key]);
    Object.assign(data, normalized);
    onChange(data);
  };
  const pendingKey = owner => `${workspaceKey(owner)}:pending:${sessionId}`;
  const storageKeyFor = (owner, pending) => (owner && pending ? pendingKey(owner) : workspaceKey(owner));
  const queueAsyncPersist = (targetKey, next, token) => {
    if (!asyncStorage) return;
    void asyncStorage.set(targetKey, next).catch(error => {
      if (token !== generation) return;
      const wrapped = Object.assign(new Error("Não foi possível atualizar a cópia expandida em IndexedDB. Exporte seus dados antes de continuar."), { code: "workspace/storage-error", cause: error });
      memoryDraft = { payload: next.payload, savedAt: next.savedAt, previousStatus: memoryDraft?.previousStatus || status };
      clearTimeout(timer); clearRecovery(); clearTimeout(deferredTimer); deferredTimer = undefined;
      emit("unsaved", wrapped);
    });
  };
  const persist = (next = envelope) => {
    const targetKey = storageKeyFor(uid, next.pending);
    const json = JSON.stringify(next);
    const useAsyncStore = Boolean(asyncStorage) && (next.schemaVersion === 2 || encoder.encode(json).length > SINGLE_DOC_MAX_BYTES);
    try {
      if (useAsyncStore) {
        const pointer = { format: IDB_POINTER_FORMAT, owner: next.owner, revision: next.revision, schemaVersion: next.schemaVersion || 1, pending: Boolean(next.pending), savedAt: next.savedAt || "" };
        storage.setItem(targetKey, JSON.stringify(pointer));
        if (uid && !next.pending) {
          storage.removeItem(pendingKey(uid));
          void asyncStorage.delete?.(pendingKey(uid)).catch(() => {});
        }
        queueAsyncPersist(targetKey, structuredClone(next), generation);
      } else {
        storage.setItem(targetKey, json);
        if (uid && !next.pending) storage.removeItem(pendingKey(uid));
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
    else if (["permission-denied", "unauthenticated", "invalid-argument", "workspace/session-changed", "workspace/storage-error", "workspace/batch-too-large"].includes(error.code)) {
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
  function finalizeSaved(saved, owner) {
    if (saved.owner !== owner || !Number.isSafeInteger(saved.revision) || saved.revision < 0) throw new Error("Cache incompatível. Exporte os dados antes de recuperar a carteira.");
    const schemaVersion = saved.schemaVersion === 2 ? 2 : 1;
    const allowMultiDoc = schemaVersion === 2 || (!owner && Boolean(asyncStorage));
    return { ...saved, schemaVersion, payload: normalizeWorkspace(saved.payload, { allowMultiDoc }) };
  }
  function prepareRead(owner) {
    const pendingRaw = owner ? storage.getItem(pendingKey(owner)) : null;
    const targetKey = pendingRaw ? pendingKey(owner) : workspaceKey(owner);
    const raw = pendingRaw || storage.getItem(workspaceKey(owner));
    if (!raw) return { async: false, value: { owner, revision: 0, schemaVersion: 1, pending: false, payload: emptyWorkspace() } };
    const saved = JSON.parse(raw);
    if (saved?.format === IDB_POINTER_FORMAT) {
      if (!asyncStorage) throw new Error("Cache expandido indisponível neste ambiente.");
      return {
        async: true,
        load: async () => {
          const full = await asyncStorage.get(targetKey);
          if (!full) throw new Error("Cópia expandida ausente no IndexedDB. Exporte ou recarregue da nuvem.");
          return finalizeSaved(full, owner);
        }
      };
    }
    return { async: false, value: finalizeSaved(saved, owner) };
  }
  function adopt(remote) {
    const schemaVersion = remote?.schemaVersion === 2 ? 2 : (envelope?.schemaVersion === 2 ? 2 : 1);
    const allowMultiDoc = schemaVersion === 2;
    const next = { owner: uid, revision: revisionOf(remote), schemaVersion, pending: false, payload: normalizeWorkspace(remote?.payload || emptyWorkspace(), { allowMultiDoc }) };
    persist(next); envelope = next;
    replace(envelope.payload, allowMultiDoc);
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
    replace(emptyWorkspace(), false);
    try {
      const prepared = prepareRead(uid);
      const loadedEnvelope = prepared.async ? await prepared.load() : prepared.value;
      if (token !== generation) return;
      envelope = loadedEnvelope;
      replace(envelope.payload, allowMultiDocFor(envelope));
    } catch (error) {
      if (token !== generation) return;
      envelope = null; emit("error", error); return;
    }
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
    const allowMultiDoc = allowMultiDocFor(envelope);
    const next = { ...envelope, schemaVersion: envelope.schemaVersion || 1, payload: normalizeWorkspace(payload, { allowMultiDoc }), pending: Boolean(uid), savedAt: new Date().toISOString() };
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
    save(payload); replace(payload, allowMultiDocFor(envelope));
  }
  // Usado apenas por operações que revertem integralmente uma tentativa falha.
  function rollbackMemoryDraft(payload = envelope.payload) {
    if (!memoryDraft) return;
    const previousStatus = memoryDraft.previousStatus;
    memoryDraft = undefined;
    replace(payload, allowMultiDocFor(envelope)); emit(previousStatus);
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
  async function migrateToV2() {
    if (!uid || !ready || !envelope || memoryDraft || inFlight) throw new Error("Aguarde a sincronização concluir antes de migrar.");
    if (envelope.pending || status !== "synced") throw new Error("Sincronize as alterações pendentes antes de migrar.");
    if (envelope.schemaVersion === 2) return envelope.revision;
    if (typeof transport.migrateToV2 !== "function") throw new Error("O transporte atual não suporta migração para o formato expandido.");
    const token = generation, owner = uid, payload = structuredClone(envelope.payload), expectedRevision = envelope.revision;
    emit("saving");
    const operation = (async () => {
      try {
        const revision = await transport.migrateToV2(owner, payload, expectedRevision);
        if (token !== generation) return revision;
        envelope = { ...envelope, revision, schemaVersion: 2, pending: false };
        persist(envelope); clearRecovery(); retryDelay = retryMs;
        emit("synced");
        return revision;
      } catch (error) {
        if (token === generation) reportFailure(error);
        throw error;
      } finally {
        if (token === generation) {
          inFlight = undefined;
          drainDeferred();
          if (token === generation && status !== "offline") ensureWatch();
        }
      }
    })();
    inFlight = operation;
    return operation;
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
        if (draft.owner === uid && draft.pending && draft.payload) drafts.push({ id, savedAt: draft.savedAt || "", payload: normalizeWorkspace(draft.payload, { allowMultiDoc: draft.schemaVersion === 2 }) });
      } catch { /* Preservar arquivos corrompidos para recuperação manual. */ }
    }
    return drafts.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }
  return { data, start, save, retrySave, rollbackMemoryDraft, flush, refresh, migrateToV2, close, pendingDrafts, get sessionVersion() { return generation; }, get uid() { return uid; }, get ready() { return ready; }, get status() { return status; }, get schemaVersion() { return envelope?.schemaVersion || 1; }, get isMultiDoc() { return allowMultiDocFor(envelope); }, get workspaceBytes() { return workspaceByteSize(data); }, get hasUnpersistedChanges() { return Boolean(memoryDraft); }, snapshot: () => structuredClone(memoryDraft ? { ...envelope, payload: memoryDraft.payload, pending: true, memoryOnly: true, savedAt: memoryDraft.savedAt } : envelope) };
}
