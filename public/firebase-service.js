const PASSKEYS_ENABLED = false; // Ativação depende de homologação e configuração explícitas.
import { firebasePasskeyClient, mountPasskeys } from './security/firebase-client.mjs';
import { EmailAuthProvider as ProvedorSenha, GoogleAuthProvider as ProvedorGoogle, reauthenticateWithCredential, reauthenticateWithPopup, signInWithCustomToken } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';

let desmontarChaves;
function mostrarChaves(usuario) {
  desmontarChaves?.();
  document.querySelector('[data-painel-chaves]')?.remove();
  const destino = document.querySelector(usuario ? 'main' : '#login-modal');
  if (!destino) return;
  const painel = document.createElement('div');
  painel.dataset.painelChaves = '';
  destino.append(painel);
  const cliente = firebasePasskeyClient({
    endpoint: 'https://marcaflow-inpi-passkeys.alexandrecostagg.workers.dev/auth/passkeys',
    currentUser: () => auth.currentUser,
    async reauthenticate(senha) {
      if (!usuario || usuario.uid !== auth.currentUser?.uid) throw new Error('Entre para continuar.');
      if (senha && usuario.email && usuario.providerData.some(p => p.providerId === 'password')) {
        await reauthenticateWithCredential(usuario, ProvedorSenha.credential(usuario.email, senha));
      } else if (usuario.providerData.some(p => p.providerId === 'google.com')) {
        await reauthenticateWithPopup(usuario, new ProvedorGoogle());
      } else {
        throw new Error('Confirme a senha da conta.');
      }
    },
    completeLogin: token => signInWithCustomToken(auth, token),
  });
  desmontarChaves = mountPasskeys(painel, cliente, { signedIn: Boolean(usuario) });
}
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import {
  getAuth,
  connectAuthEmulator,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  connectFirestoreEmulator,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  deleteDoc,
  Timestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";
import { selectFirebaseRuntime } from "./firebase-runtime.js?v=2026.12.01";
import { createFirebaseWorkspaceTransport } from "./firebase-workspace.js?v=2026.12.01";
import { createPortalToken, portalId } from "./portal.js?v=2026.12.01";

const runtime = selectFirebaseRuntime(new URL(location.href));
const app = initializeApp(runtime.config);
const auth = getAuth(app);
const db = getFirestore(app);
if (runtime.emulator) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8088);
}

const transport = createFirebaseWorkspaceTransport({
  auth,
  db,
  sdk: { collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp, writeBatch }
});

async function login(email, password) {
  if (!email || !password) {
    const error = new Error("E-mail e senha são obrigatórios.");
    error.code = "auth/empty-credentials";
    throw error;
  }
  if (String(email).length < 5 || String(email).length > 254) {
    const error = new Error("E-mail inválido.");
    error.code = "auth/invalid-email";
    throw error;
  }
  if (String(password).length < 6) {
    const error = new Error("Senha deve ter pelo menos 6 caracteres.");
    error.code = "auth/wrong-password";
    throw error;
  }
  try {
    return await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    if (error.code === "auth/too-many-requests") {
      const newError = new Error("Muitas tentativas. Aguarde 30 segundos e tente novamente.");
      newError.code = error.code;
      throw newError;
    }
    throw error;
  }
}

async function logout() {
  return signOut(auth);
}

async function getIdToken() {
  return auth.currentUser ? auth.currentUser.getIdToken() : "";
}

window.marcaFlowCloud = {
  emulator: runtime.emulator,
  auth,
  login,
  logout,
  loadWorkspace: transport.load,
  saveWorkspace: transport.save,
  watchWorkspace: transport.watch,
  migrateWorkspaceToV2: transport.migrateToV2,
  getIdToken,
  async createClientPortal(payload) {
    const user = auth.currentUser;
    if (!user) throw new Error("Entre na conta para compartilhar um acompanhamento.");
    const token = createPortalToken();
    const id = await portalId(token);
    await setDoc(doc(db, "client_portals", id), { ownedBy: user.uid, payload, createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000) });
    return { id, token };
  },
  async revokeClientPortal(id) {
    if (!auth.currentUser) throw new Error("Entre na conta para revogar o link.");
    await deleteDoc(doc(db, "client_portals", id));
  }
};

onAuthStateChanged(auth, user => {
  if (PASSKEYS_ENABLED && !runtime.emulator) mostrarChaves(user);
  window.marcaFlowCloud.currentUser = user;
  window.dispatchEvent(new CustomEvent("marcaflow:auth", { detail: { user } }));
});

window.dispatchEvent(new Event("marcaflow:cloud-ready"));
