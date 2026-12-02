import { execFileSync } from 'node:child_process';
import { verifyDeploy } from './verify-deploy.js';
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
// A sessão local é uma opção explícita; CI continua exigindo credenciais próprias.
const localSession = process.argv.includes('--local-session');
if (localSession && process.env.CI) throw new Error('Sessão local não é permitida na CI.');
if (!localSession) for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'GOOGLE_APPLICATION_CREDENTIALS']) if (!process.env[name]) throw new Error(`Variável obrigatória ausente: ${name}`);
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) throw new Error('Faça commit das alterações antes de publicar.');
if (execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim() !== 'main') throw new Error('Publique somente a main integrada.');
run('node', ['scripts/security-check.js']);
run('npm', ['audit', '--audit-level=high']);
run('npm', ['run', 'test:toolchain']);
run('npm', ['run', 'check']);
run('npm', ['run', 'test:rules']);
run('npm', ['run', 'test:auth']);
run('node_modules/.bin/firebase', ['deploy', '--only', 'firestore:rules', '--project', 'marcaflow-inpi', '--non-interactive']);
run('node_modules/.bin/wrangler', ['pages', 'deploy', 'public/', '--project-name', 'marcaflow', '--branch', 'main']);
await verifyDeploy('https://marcaflow.pages.dev');
