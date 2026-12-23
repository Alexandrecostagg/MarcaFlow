import { COLLECTIONS, FINANCIAL_COLLECTIONS, SUBCOLLECTIONS, emptyWorkspace } from "./workspace.js?v=2026.12.01";

const MAX_TX_ENTITY_OPS = 450;
const BATCH_CHUNK_SIZE = 400;
const ORDER_STEP = 1024;

function getCollectionItems(payload, col) {
  return COLLECTIONS.includes(col) ? (payload[col] || []) : (payload.financial?.[col] || []);
}

function setCollectionItems(payload, col, items) {
  if (COLLECTIONS.includes(col)) payload[col] = items;
  else payload.financial[col] = items;
}

function safeDocId(item, index, usedIds) {
  const raw = item?.id;
  if (typeof raw === "string" && raw.length > 0 && raw.length <= 512 && !raw.includes("/") && raw !== "." && raw !== ".." && !usedIds.has(raw)) {
    usedIds.add(raw);
    return raw;
  }
  let fallback = `__item_${index}`;
  while (usedIds.has(fallback)) fallback = `__item_${index}_${usedIds.size}`;
  usedIds.add(fallback);
  return fallback;
}

function assignOrders(items, previousOrders = new Map()) {
  const used = new Set();
  const entries = items.map((item, index) => ({ id: safeDocId(item, index, used), item }));
  const nextOrders = new Map();
  const nextItemsById = new Map();
  if (!entries.length) return { entries, nextOrders, nextItemsById };

  if (previousOrders.size === 0) {
    entries.forEach((entry, index) => {
      nextOrders.set(entry.id, index * ORDER_STEP);
      nextItemsById.set(entry.id, entry.item);
    });
    return { entries, nextOrders, nextItemsById };
  }

  let prevOrder = null;
  for (let index = 0; index < entries.length; index++) {
    const { id, item } = entries[index];
    nextItemsById.set(id, item);
    const existing = previousOrders.get(id);
    if (existing !== undefined && (prevOrder === null || existing > prevOrder)) {
      let nextConflict = false;
      for (let ahead = index + 1; ahead < entries.length; ahead++) {
        const aheadExisting = previousOrders.get(entries[ahead].id);
        if (aheadExisting !== undefined && aheadExisting <= existing) {
          nextConflict = true;
          break;
        }
      }
      if (!nextConflict) {
        nextOrders.set(id, existing);
        prevOrder = existing;
        continue;
      }
    }

    let nextAnchor = null;
    let nextAnchorOffset = 0;
    for (let ahead = index + 1; ahead < entries.length; ahead++) {
      const aheadExisting = previousOrders.get(entries[ahead].id);
      if (aheadExisting !== undefined && (prevOrder === null || aheadExisting > prevOrder)) {
        nextAnchor = aheadExisting;
        nextAnchorOffset = ahead - index;
        break;
      }
    }

    let assigned;
    if (prevOrder === null && nextAnchor !== null) {
      assigned = nextAnchor - nextAnchorOffset * ORDER_STEP;
    } else if (prevOrder !== null && nextAnchor !== null && (nextAnchor - prevOrder) >= 2) {
      assigned = prevOrder + Math.floor((nextAnchor - prevOrder) / 2);
    } else if (prevOrder !== null) {
      assigned = prevOrder + ORDER_STEP;
    } else {
      assigned = index * ORDER_STEP;
    }
    nextOrders.set(id, assigned);
    prevOrder = assigned;
  }
  return { entries, nextOrders, nextItemsById };
}

function buildStateFromPayload(payload, revision, schemaVersion, existingOrders = new Map()) {
  const orders = new Map();
  const itemsById = new Map();
  for (const col of SUBCOLLECTIONS) {
    const { nextOrders, nextItemsById } = assignOrders(getCollectionItems(payload, col), existingOrders.get(col));
    orders.set(col, nextOrders);
    itemsById.set(col, nextItemsById);
  }
  return { revision, schemaVersion, payload: structuredClone(payload), orders, itemsById };
}

function buildEntityOps(payload, previousState, fullWrite = false) {
  const ops = [];
  const nextOrders = new Map();
  const nextItemsById = new Map();
  for (const col of SUBCOLLECTIONS) {
    const items = getCollectionItems(payload, col);
    const prevOrders = fullWrite ? new Map() : (previousState?.orders?.get(col) || new Map());
    const prevItems = fullWrite ? new Map() : (previousState?.itemsById?.get(col) || new Map());
    const { entries, nextOrders: colOrders, nextItemsById: colItems } = assignOrders(items, prevOrders);
    nextOrders.set(col, colOrders);
    nextItemsById.set(col, colItems);
    for (const { id, item } of entries) {
      const order = colOrders.get(id);
      if (fullWrite || !prevItems.has(id) || prevOrders.get(id) !== order || JSON.stringify(prevItems.get(id)) !== JSON.stringify(item)) {
        ops.push({ type: "set", col, docId: id, order, data: item });
      }
    }
    if (!fullWrite) {
      for (const prevId of prevItems.keys()) {
        if (!colItems.has(prevId)) ops.push({ type: "delete", col, docId: prevId });
      }
    }
  }
  return { ops, nextOrders, nextItemsById };
}

function buildManifestData(uid, payload, revision) {
  const manifest = {
    ownedBy: uid,
    schemaVersion: 2,
    revision,
    updatedAt: null,
    counts: {
      clients: payload.clients.length,
      processes: payload.processes.length,
      documents: payload.documents.length,
      movements: payload.movements.length
    }
  };
  if (payload.alertConfig) manifest.alertConfig = payload.alertConfig;
  return manifest;
}

// Adaptador compartilhado pela aplicação e pelos testes no emulador.
export function createFirebaseWorkspaceTransport({ auth, db, sdk }) {
  const refFor = uid => sdk.doc(db, "users", uid, "workspaces", "principal");
  const subdocRef = (uid, col, docId) => sdk.doc(db, "users", uid, "workspaces", "principal", col, docId);
  const subcolRef = (uid, col) => sdk.collection(db, "users", uid, "workspaces", "principal", col);
  const cache = new Map();

  const assertOwner = uid => {
    if (!uid || auth.currentUser?.uid !== uid) {
      const error = new Error("A conta mudou. Entre novamente para sincronizar.");
      error.code = "workspace/session-changed";
      throw error;
    }
  };

  const conflictError = () => {
    const error = new Error("Outra sessão alterou esta carteira. Exporte suas alterações e carregue a versão da nuvem.");
    error.code = "workspace/conflict";
    return error;
  };

  const decodeV1 = snapshot => {
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    return { payload: data.payload, revision: data.revision || 0, schemaVersion: 1 };
  };

  async function loadV2FromPrincipal(uid, principalData) {
    const snaps = await Promise.all(SUBCOLLECTIONS.map(col => sdk.getDocsFromServer(subcolRef(uid, col))));
    assertOwner(uid);
    const payload = emptyWorkspace();
    if (principalData.alertConfig) payload.alertConfig = principalData.alertConfig;
    const orders = new Map();
    const itemsById = new Map();
    SUBCOLLECTIONS.forEach((col, index) => {
      const docs = snaps[index].docs
        .map(entry => entry.data())
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const colOrders = new Map();
      const colItems = new Map();
      const items = [];
      for (const entry of docs) {
        colOrders.set(entry.id, entry.order ?? 0);
        colItems.set(entry.id, entry.data);
        items.push(entry.data);
      }
      orders.set(col, colOrders);
      itemsById.set(col, colItems);
      setCollectionItems(payload, col, items);
    });
    const revision = principalData.revision || 0;
    cache.set(uid, { revision, schemaVersion: 2, payload: structuredClone(payload), orders, itemsById });
    return { payload, revision, schemaVersion: 2 };
  }

  function applyOp(target, uid, op, timestamp) {
    const ref = subdocRef(uid, op.col, op.docId);
    if (op.type === "delete") target.delete(ref);
    else target.set(ref, { ownedBy: uid, id: op.docId, order: op.order, data: op.data, updatedAt: timestamp });
  }

  async function commitChunkedV2(uid, payload, expectedRevision, ops, nextOrders, nextItemsById, requireV1 = false) {
    const headOps = ops.length > MAX_TX_ENTITY_OPS ? ops.slice(0, ops.length - BATCH_CHUNK_SIZE) : [];
    const tailOps = ops.length > MAX_TX_ENTITY_OPS ? ops.slice(ops.length - BATCH_CHUNK_SIZE) : ops;
    if (headOps.length) {
      const currentPrincipal = await sdk.getDocFromServer(refFor(uid));
      assertOwner(uid);
      const currentRevision = currentPrincipal.exists() ? currentPrincipal.data().revision || 0 : 0;
      if (currentRevision !== expectedRevision) throw conflictError();
      if (requireV1 && currentPrincipal.exists() && currentPrincipal.data().schemaVersion === 2) return currentRevision;
      for (let offset = 0; offset < headOps.length; offset += BATCH_CHUNK_SIZE) {
        const batch = sdk.writeBatch(db);
        const ts = sdk.serverTimestamp();
        for (const op of headOps.slice(offset, offset + BATCH_CHUNK_SIZE)) applyOp(batch, uid, op, ts);
        await batch.commit();
        assertOwner(uid);
      }
    }

    const audit = sdk.doc(db, "audit_logs", `${uid}-${crypto.randomUUID()}`);
    const nextRevision = await sdk.runTransaction(db, async transaction => {
      assertOwner(uid);
      const ref = refFor(uid);
      const snapshot = await transaction.get(ref);
      const revision = snapshot.exists() ? snapshot.data().revision || 0 : 0;
      if (revision !== expectedRevision) throw conflictError();
      if (requireV1 && snapshot.exists() && snapshot.data().schemaVersion === 2) return revision;
      assertOwner(uid);
      const ts = sdk.serverTimestamp();
      for (const op of tailOps) applyOp(transaction, uid, op, ts);
      const manifest = buildManifestData(uid, payload, revision + 1);
      manifest.updatedAt = ts;
      transaction.set(ref, manifest);
      transaction.set(audit, {
        userId: uid,
        action: "workspace.save",
        timestamp: ts,
        revision: revision + 1,
        processCount: payload.processes.length,
        clientCount: payload.clients.length
      });
      return revision + 1;
    });
    cache.set(uid, { revision: nextRevision, schemaVersion: 2, payload: structuredClone(payload), orders: nextOrders, itemsById: nextItemsById });
    return nextRevision;
  }

  return {
    async load(uid) {
      assertOwner(uid);
      const snapshot = await sdk.getDocFromServer(refFor(uid));
      assertOwner(uid);
      if (!snapshot.exists()) {
        cache.delete(uid);
        return null;
      }
      const data = snapshot.data();
      if (data.schemaVersion === 2) return loadV2FromPrincipal(uid, data);
      const decoded = decodeV1(snapshot);
      cache.set(uid, buildStateFromPayload(decoded.payload, decoded.revision, 1));
      return decoded;
    },

    watch(uid, next, error) {
      assertOwner(uid);
      return sdk.onSnapshot(refFor(uid), snapshot => {
        if (auth.currentUser?.uid !== uid || snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return;
        if (!snapshot.exists()) {
          cache.delete(uid);
          next(null);
          return;
        }
        const docData = snapshot.data();
        if (docData.schemaVersion !== 2) {
          const decoded = decodeV1(snapshot);
          cache.set(uid, buildStateFromPayload(decoded.payload, decoded.revision, 1));
          next(decoded);
          return;
        }
        const cached = cache.get(uid);
        if (cached && cached.schemaVersion === 2 && cached.revision === docData.revision) {
          next({ payload: structuredClone(cached.payload), revision: cached.revision, schemaVersion: 2 });
          return;
        }
        void loadV2FromPrincipal(uid, docData).then(result => {
          if (auth.currentUser?.uid === uid) next(result);
        }, err => {
          if (auth.currentUser?.uid === uid) error?.(err);
        });
      }, error);
    },

    async save(uid, payload, expectedRevision) {
      assertOwner(uid);
      let cached = cache.get(uid);
      if (!cached || cached.revision !== expectedRevision) {
        const remote = await this.load(uid);
        if ((remote?.revision || 0) !== expectedRevision) throw conflictError();
        cached = cache.get(uid);
      }

      if (cached?.schemaVersion === 2) {
        const { ops, nextOrders, nextItemsById } = buildEntityOps(payload, cached, false);
        return commitChunkedV2(uid, payload, expectedRevision, ops, nextOrders, nextItemsById, false);
      }

      const audit = sdk.doc(db, "audit_logs", `${uid}-${crypto.randomUUID()}`);
      const nextRevision = await sdk.runTransaction(db, async transaction => {
        assertOwner(uid);
        const ref = refFor(uid);
        const snapshot = await transaction.get(ref);
        const revision = snapshot.exists() ? snapshot.data().revision || 0 : 0;
        if (revision !== expectedRevision) throw conflictError();
        if (snapshot.exists() && snapshot.data().schemaVersion === 2) throw conflictError();
        assertOwner(uid);
        transaction.set(ref, { payload, revision: revision + 1, ownedBy: uid, updatedAt: sdk.serverTimestamp() });
        transaction.set(audit, {
          userId: uid,
          action: "workspace.save",
          timestamp: sdk.serverTimestamp(),
          revision: revision + 1,
          processCount: payload.processes.length,
          clientCount: payload.clients.length
        });
        return revision + 1;
      });
      cache.set(uid, buildStateFromPayload(payload, nextRevision, 1));
      return nextRevision;
    },

    async migrateToV2(uid, payload, expectedRevision) {
      assertOwner(uid);
      const { ops, nextOrders, nextItemsById } = buildEntityOps(payload, null, true);
      return commitChunkedV2(uid, payload, expectedRevision, ops, nextOrders, nextItemsById, true);
    }
  };
}
