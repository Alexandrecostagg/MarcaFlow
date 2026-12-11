const FIREBASE_CERTS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const FIREBASE_PROJECT_ID = "marcaflow-inpi";
const RATE_LIMIT_WINDOW_MS = 60000;
const RATE_LIMIT_MAX = 20;
const rateLimitStore = new Map();

export const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY"
};

export function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: jsonHeaders });
}

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

export async function verifyFirebaseToken(request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw new Error("missing-token");

  const parts = token.split(".");
  const [headerPart, payloadPart, signaturePart] = parts;
  if (parts.length !== 3 || !headerPart || !payloadPart || !signaturePart) throw new Error("malformed-token");

  const header = decodeJwtPart(headerPart);
  const payload = decodeJwtPart(payloadPart);
  const now = Math.floor(Date.now() / 1000);
  const issuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("invalid-algorithm");
  if (payload.aud !== FIREBASE_PROJECT_ID) throw new Error("invalid-audience");
  if (payload.iss !== issuer) throw new Error("invalid-issuer");
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) throw new Error("invalid-subject");
  if (!Number.isSafeInteger(payload.exp) || !Number.isSafeInteger(payload.iat) || payload.exp <= now || payload.iat > now + 60 || payload.exp <= payload.iat) throw new Error("invalid-time");

  const response = await fetch(FIREBASE_CERTS_URL, {
    headers: { accept: "application/json" },
    cf: { cacheTtl: 3600, cacheEverything: true },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("jwks-unavailable");
  const jwks = await response.json();
  const jwk = (jwks.keys || []).find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("unknown-key");

  const cryptoKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const verified = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    base64UrlToBytes(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  );
  if (!verified) throw new Error("invalid-signature");
  return payload;
}

export function checkRateLimit(userId) {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const userEntries = rateLimitStore.get(userId) || [];
  const validEntries = userEntries.filter(t => t > windowStart);
  if (validEntries.length >= RATE_LIMIT_MAX) {
    throw new Error("rate-limit");
  }
  validEntries.push(now);
  rateLimitStore.set(userId, validEntries);
  if (rateLimitStore.size > 1000) {
    const entries = [...rateLimitStore.entries()].filter(([, times]) => times.some(t => t > windowStart));
    rateLimitStore.clear();
    for (const [uid, times] of entries) rateLimitStore.set(uid, times);
  }
}

export async function authenticateRequest(request) {
  try {
    const tokenPayload = await verifyFirebaseToken(request);
    checkRateLimit(tokenPayload.sub);
    return { ok: true, uid: tokenPayload.sub };
  } catch (error) {
    if (error.message === "rate-limit") {
      return { ok: false, response: json({ error: "Limite de requisições excedido. Aguarde 1 minuto.", fallback: true, sources: [] }, 429) };
    }
    return { ok: false, response: json({ error: "Autenticacao obrigatoria.", fallback: true, sources: [] }, 401) };
  }
}

export async function readLimitedJson(request, maxBytes = 12000) {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > maxBytes) return { errorResponse: json({ error: "Payload muito grande." }, 413) };
  try {
    const reader = request.body?.getReader();
    const chunks = [];
    let bytes = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          await reader.cancel();
          return { errorResponse: json({ error: "Payload muito grande." }, 413) };
        }
        chunks.push(value);
      }
    }
    const payload = JSON.parse(await new Blob(chunks).text());
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { errorResponse: json({ error: "JSON invalido." }, 400) };
    }
    return { payload };
  } catch {
    return { errorResponse: json({ error: "JSON invalido." }, 400) };
  }
}

export function sanitizeText(value) {
  return String(value || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?script\b/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+\s*=/gi, "")
    .replace(/data:text\/html/gi, "")
    .replace(/[`\\"']/g, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .trim();
}

export function resolveBackendBaseUrl(rawUrl) {
  const value = String(rawUrl || "").trim();
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}
