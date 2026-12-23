import fs from 'node:fs';
import path from 'node:path';
const suspicious = [/BEGIN [A-Z ]*PRIVATE KEY/, /\bAKIA[0-9A-Z]{16}\b/, /\bsk_live_[A-Za-z0-9]+/, /MarcaFlow@/];
function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) scan(file);
    else if (suspicious.some(pattern => pattern.test(fs.readFileSync(file, 'utf8')))) throw new Error(`Possível segredo em ${file}. Revise localmente antes de publicar.`);
  }
}
scan('public'); scan('functions'); scan('workers');
const headers = fs.readFileSync('public/_headers', 'utf8');
if (!headers.includes('Content-Security-Policy:') || /script-src[^;]*(?:unsafe-eval|unsafe-inline)/.test(headers)) throw new Error('Política de scripts ausente ou permissiva.');
console.log('Verificação de segredos e política de scripts concluída.');
