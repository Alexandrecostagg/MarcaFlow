import { execFileSync } from 'node:child_process';
import { verifyDeploy } from './verify-deploy.js';
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
// npm fornece o caminho do CLI; executar via Node também funciona no Windows.
const runNpm = args => {
  if (!process.env.npm_execpath) throw new Error('Execute a publicação por npm run deploy ou npm run deploy:local.');
  run(process.execPath, [process.env.npm_execpath, ...args]);
};
// A sessão local é uma opção explícita; CI continua exigindo credenciais próprias.
const localSession = process.argv.includes('--local-session');
if (localSession && process.env.CI) throw new Error('Sessão local não é permitida na CI.');
if (!localSession) for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'GOOGLE_APPLICATION_CREDENTIALS']) if (!process.env[name]) throw new Error(`Variável obrigatória ausente: ${name}`);
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) throw new Error('Faça commit das alterações antes de publicar.');
if (execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim() !== 'main') throw new Error('Publique somente a main integrada.');
run(process.execPath, ['scripts/security-check.js']);
runNpm(['audit', '--audit-level=high']);
runNpm(['run', 'test:toolchain']);
runNpm(['run', 'check']);
runNpm(['run', 'test:rules']);
runNpm(['run', 'test:auth']);
run(process.execPath, ['node_modules/firebase-tools/lib/bin/firebase.js', 'deploy', '--only', 'firestore:rules', '--project', 'marcaflow-inpi', '--non-interactive']);
run(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--config', 'workers/inpi-bridge/wrangler.toml']);
run(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'pages', 'deploy', 'public/', '--project-name', 'marcaflow', '--branch', 'main']);
await verifyDeploy('https://marcaflow.pages.dev');
