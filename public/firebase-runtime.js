import { firebaseConfig } from "./firebase-config.js?v=2026.12.01";

// A homologação usa um projeto fictício e nunca recorre à produção em caso de falha.
export function selectFirebaseRuntime(url) {
  const requested = url.searchParams.get("emulator") === "1";
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (requested && !loopback) throw new Error("Emuladores disponíveis somente no ambiente local.");
  return requested ? {
    emulator: true,
    config: { apiKey: "fake-api-key", projectId: "demo-marcaflow", appId: "demo-marcaflow", authDomain: "demo-marcaflow.firebaseapp.com" }
  } : { emulator: false, config: firebaseConfig };
}
