import fs from 'node:fs';

async function checkBuildOnce(base, expected, fetchImpl) {
  for (const route of ['/', '/api/health', '/api/inpi-health', '/build-info.json']) {
    const response = await fetchImpl(new URL(route, base), { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Falha HTTP em ${route}: ${response.status}`);
    if (route === '/api/health' && (await response.json()).status !== 'ok') throw new Error('A função de saúde não respondeu corretamente.');
    if (route === '/api/inpi-health' && (await response.json()).status !== 'ok') throw new Error('O índice INPI não respondeu corretamente pela conexão privada.');
    if (route === '/build-info.json') {
      const live = await response.json();
      if (live.commit !== expected.commit || live.sourceHash !== expected.sourceHash) throw new Error('A versão publicada difere do build validado.');
    }
  }
}

export async function verifyDeploy(baseUrl, expected = JSON.parse(fs.readFileSync('public/build-info.json', 'utf8')), { retries = 6, delayMs = 2500, fetchImpl = fetch } = {}) {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:') throw new Error('A verificação remota exige HTTPS.');
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await checkBuildOnce(base, expected, fetchImpl);
      console.log(`Versão publicada confirmada: ${expected.commit.slice(0, 7)}.`);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < retries && delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

if (process.argv[1]?.endsWith('/verify-deploy.js')) await verifyDeploy(process.argv[2]);
