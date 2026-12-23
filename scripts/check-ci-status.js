import { pathToFileURL } from 'node:url';

export const requiredChecks = ['quality (22.x)', 'quality (24.x)', 'firestore-rules', 'security'];

// Um monitor HTTP verde não substitui os checks obrigatórios de qualidade.
export async function checkCiStatus({ repository, sha, token, fetchImpl = fetch }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '') || !/^[a-f0-9]{40}$/.test(sha || '') || !token) {
    throw new Error('Informe repositório, SHA completo e token de leitura dos checks.');
  }
  const runs = [];
  for (let page = 1; page <= 10; page++) {
    const response = await fetchImpl(`https://api.github.com/repos/${repository}/commits/${sha}/check-runs?filter=latest&per_page=100&page=${page}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
      redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`Não foi possível conferir os checks: HTTP ${response.status}.`);
    const data = await response.json();
    if (!Array.isArray(data.check_runs)) throw new Error('Resposta de checks inválida.');
    runs.push(...data.check_runs);
    if (data.check_runs.length < 100) break;
    if (page === 10) throw new Error('Limite de paginação dos checks excedido.');
  }
  const checks = requiredChecks.map(name => {
    const run = runs.filter(item => item.name === name && item.app?.slug === 'github-actions')
      .sort((a, b) => b.id - a.id)[0];
    return { name, status: run?.status || 'missing', conclusion: run?.conclusion || null,
      ok: run?.status === 'completed' && run.conclusion === 'success' };
  });
  return { ok: checks.every(check => check.ok), repository, sha, checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await checkCiStatus({ repository: process.env.GITHUB_REPOSITORY, sha: process.env.GITHUB_SHA, token: process.env.GH_TOKEN });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
