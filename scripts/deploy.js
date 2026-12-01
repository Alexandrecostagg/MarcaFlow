import { execFileSync } from 'node:child_process';
import { verifyDeploy } from './verify-deploy.js';
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
// A publicação é explícita. Um pipeline verde sem credenciais nunca conta como deploy.
for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'GOOGLE_APPLICATION_CREDENTIALS']) if (!process.env[name]) throw new Error(`Variável obrigatória ausente: ${name}`);
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) throw new Error('Faça commit das alterações antes de publicar.');
run('npm', ['run', 'check']);
run('npm', ['run', 'test:rules']);
run('node_modules/.bin/firebase', ['deploy', '--only', 'firestore:rules', '--project', 'marcaflow-inpi', '--non-interactive']);
run('node_modules/.bin/wrangler', ['pages', 'deploy', 'public/', '--project-name', 'marcaflow', '--branch', 'main']);
await verifyDeploy('https://marcaflow.pages.dev');
