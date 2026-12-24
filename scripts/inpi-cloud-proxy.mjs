// Proxy temporário para operações privadas, sem publicar URL de administração.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'marcaflow-cloud-proxy-'));
fs.writeFileSync(path.join(directory, 'index.js'), 'export default {fetch(request,env){return env.CLOUD.fetch(request);}};\n');
fs.writeFileSync(path.join(directory, 'wrangler.toml'), 'name = "marcaflow-inpi-admin-preview"\nmain = "index.js"\ncompatibility_date = "2026-12-23"\n[[services]]\nbinding = "CLOUD"\nservice = "marcaflow-inpi-cloud"\n');
const child = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--remote', '--config', path.join(directory, 'wrangler.toml'), '--ip', '127.0.0.1', '--port', '8899', '--inspector-port', '9233'], { stdio: 'inherit' });
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
child.on('exit', code => { fs.rmSync(directory, { recursive: true, force: true }); process.exitCode = code || 0; });
