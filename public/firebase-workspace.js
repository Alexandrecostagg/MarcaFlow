// Adaptador compartilhado pela aplicação e pelos testes no emulador.
export function createFirebaseWorkspaceTransport({ auth, db, sdk }) {
  const refFor = uid => sdk.doc(db, "users", uid, "workspaces", "principal");
  const assertOwner = uid => {
    if (!uid || auth.currentUser?.uid !== uid) {
      const error = new Error("A conta mudou. Entre novamente para sincronizar.");
      error.code = "workspace/session-changed";
      throw error;
    }
  };
  const decode = snapshot => snapshot.exists() ? { payload: snapshot.data().payload, revision: snapshot.data().revision || 0 } : null;
  return {
    async load(uid) {
      assertOwner(uid);
      const snapshot = await sdk.getDocFromServer(refFor(uid));
      assertOwner(uid);
      return decode(snapshot);
    },
    watch(uid, next, error) {
      assertOwner(uid);
      return sdk.onSnapshot(refFor(uid), snapshot => {
        if (auth.currentUser?.uid === uid && !snapshot.metadata.hasPendingWrites && !snapshot.metadata.fromCache) next(decode(snapshot));
      }, error);
    },
    async save(uid, payload, expectedRevision) {
      assertOwner(uid);
      const audit = sdk.doc(db, "audit_logs", `${uid}-${crypto.randomUUID()}`);
      return sdk.runTransaction(db, async transaction => {
        assertOwner(uid);
        const ref = refFor(uid);
        const snapshot = await transaction.get(ref);
        const revision = snapshot.exists() ? snapshot.data().revision || 0 : 0;
        if (revision !== expectedRevision) {
          const error = new Error("Outra sessão alterou esta carteira. Exporte suas alterações e carregue a versão da nuvem.");
          error.code = "workspace/conflict";
          throw error;
        }
        assertOwner(uid);
        transaction.set(ref, { payload, revision: revision + 1, ownedBy: uid, updatedAt: sdk.serverTimestamp() });
        transaction.set(audit, { userId: uid, action: "workspace.save", timestamp: sdk.serverTimestamp(), revision: revision + 1, processCount: payload.processes.length, clientCount: payload.clients.length });
        return revision + 1;
      });
    }
  };
}
