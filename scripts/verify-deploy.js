import fs from 'node:fs';
export async function verifyDeploy(baseUrl, expected = JSON.parse(fs.readFileSync('public/build-info.json', 'utf8'))) {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:') throw new Error('A verificação remota exige HTTPS.');
  for (const route of ['/', '/api/health', '/build-info.json']) {
    const response = await fetch(new URL(route, base), { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Falha HTTP em ${route}: ${response.status}`);
    if (route === '/api/health' && (await response.json()).status !== 'ok') throw new Error('A função de saúde não respondeu corretamente.');
    if (route === '/build-info.json') {
      const live = await response.json();
      if (live.commit !== expected.commit || live.sourceHash !== expected.sourceHash) throw new Error('A versão publicada difere do build validado.');
    }
  }
  console.log(`Versão publicada confirmada: ${expected.commit.slice(0, 7)}.`);
}
if (process.argv[1]?.endsWith('/verify-deploy.js')) await verifyDeploy(process.argv[2]);
