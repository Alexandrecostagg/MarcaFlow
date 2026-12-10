// Armazenamento local assíncrono em IndexedDB para carteiras e cópias acima da cota do localStorage.
const DB_NAME = "marcaflow-cache-v1";
const STORE_NAME = "entries";

export function isIdbAvailable() {
  return typeof indexedDB !== "undefined";
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!isIdbAvailable()) { reject(new Error("IndexedDB indisponível.")); return; }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Falha ao abrir IndexedDB."));
  });
}

async function withStore(mode, action) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = action(store);
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error || req?.error || new Error("Erro na transação IndexedDB."));
      tx.onabort = () => reject(tx.error || new Error("Transação IndexedDB abortada."));
    });
  } finally {
    db.close();
  }
}

export async function idbGet(key) {
  const record = await withStore("readonly", store => store.get(key));
  return record?.value ?? null;
}

export async function idbSet(key, value) {
  await withStore("readwrite", store => store.put({ key, value }));
}

export async function idbDelete(key) {
  await withStore("readwrite", store => store.delete(key));
}

export async function idbEntries(prefix) {
  const all = await withStore("readonly", store => store.getAll());
  return (all || []).filter(entry => entry.key?.startsWith(prefix)).map(entry => ({ key: entry.key, value: entry.value }));
}

export const browserAsyncStorage = {
  get: idbGet,
  set: idbSet,
  delete: idbDelete,
  entries: idbEntries
};
