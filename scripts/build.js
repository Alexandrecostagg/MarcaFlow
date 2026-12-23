import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
function files(directory) { return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(path.join(directory, entry.name)) : [path.join(directory, entry.name)]); }
const source = [...files('public'), ...files('functions')].filter(file => file !== 'public/build-info.json').sort();
for (const file of source.filter(file => file.endsWith('.js'))) execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
for (const file of source.filter(file => file.endsWith('.html'))) {
  const html = fs.readFileSync(file, 'utf8');
  for (const match of html.matchAll(/(?:src|href)="(\.\/[^"?#]+)(?:[^\"]*)"/g)) {
    if (!fs.existsSync(path.resolve(path.dirname(file), match[1]))) throw new Error(`Asset ausente em ${file}: ${match[1]}`);
  }
}
execFileSync(process.execPath, ['--experimental-vm-modules', 'scripts/link-modules.js'], { stdio: 'inherit' });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const hash = createHash('sha256');
for (const file of source) hash.update(file).update(fs.readFileSync(file));
fs.writeFileSync('public/build-info.json', JSON.stringify({ version: JSON.parse(fs.readFileSync('package.json')).version, commit, sourceHash: hash.digest('hex'), builtAt: new Date().toISOString() }, null, 2) + '\n');
console.log(`Build validado: ${source.length} arquivos; commit ${commit.slice(0, 7)}.`);
