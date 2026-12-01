import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
const modules = new Map();
function load(file) {
  if (!modules.has(file)) modules.set(file, new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file }));
  return modules.get(file);
}
await load(path.resolve('public/main.js')).link((specifier, parent) => load(path.resolve(path.dirname(parent.identifier), specifier.split('?')[0])));
console.log(`Imports/exports validados em ${modules.size} módulos.`);
