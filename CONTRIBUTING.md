# Contribuindo

Use branches `codex/…`, commits claros e mudanças verificáveis. Não inclua senhas, contas de serviço, chaves privadas, carteiras reais ou cópias de clientes no Git.

## Ambiente

Node.js 22.22.2+ ou 24.15+, npm, Python 3.9+ e Java 21. Execute `npm ci` com o lockfile versionado.

```sh
npm run check
npm run test:rules
npm run test:auth
python3 -m unittest discover -s tests -p 'test_*.py'
node scripts/security-check.js
npm audit --audit-level=high
```

Os testes de regras usam `demo-marcaflow` no emulador. Não substitua esse ID pelo projeto de produção. Fixtures devem ser sintéticas. Um teste que verifica apenas uma mensagem ou um import não comprova fluxo de usuário; acrescente regressões para perda de dados, isolamento e falhas reais.

`npm run dev` inicia o servidor local. Para testes autenticados, execute `npm run dev:emulators` e `npm run dev:homologation`, e abra `http://127.0.0.1:3400/?emulator=1` com contas sintéticas. Confira formulários, teclado, mobile/desktop, reconexão, troca de conta e restauração.

## Pull requests

Explique o problema, a mudança de comportamento, a validação e limitações relevantes. Mudanças em persistência precisam preservar dados anteriores e incluir um caminho de recuperação. O status “Sincronizado” exige confirmação remota.

A publicação ocorre explicitamente na main após os checks e validação de homologação. O deploy não pode ser declarado bem-sucedido se as etapas foram puladas ou se o commit/hash publicado não corresponde ao build.

As dependências são de desenvolvimento/validação. A main usa o parser oficial tar 8.0.5 por tools/tar-compat, com install-links=true em .npmrc. A ponte mantém a API de stream do node-gyp e delega as validações ao parser corrigido. Não reintroduzir tar 7 nem substituir a ponte por um commit upstream não lançado.

Execute npm run test:toolchain após npm ci. A suíte verifica extração HTTP/local pelo node-gyp real, rejeição de arquivo truncado e checksum incorreto, empacotamento pelo Firebase CLI e RE2. Ela complementa os testes de segurança de tests/tar-compat.test.js.

Manter npm audit --audit-level=high, os checks obrigatórios e a publicação explícita na main. A publicação local exige auditoria, verificação estática e compatibilidade antes das operações remotas. Alertas moderados remanescentes precisam de avaliação própria; não usar npm audit fix --force para fazer downgrade incompatível.

Para mudanças no INPI, valide `npx wrangler deploy --dry-run --config workers/inpi-cloud/wrangler.toml`. Os testes usam SQLite real no runtime local Cloudflare, ZIP/XML sintéticos, checksum, importação retomável, pesquisa por processo, fonética, classes e atualização atômica. O Worker é privado; Pages usa o binding `INPI_INDEX`. O mesmo secret `INPI_SERVICE_TOKEN` deve existir nos dois serviços, fora do Git. A publicação verifica `/api/inpi-health` e commit/hash. `node scripts/smoke-inpi-live.mjs --execute` funciona sem API local: usa uma identidade Firebase sintética temporária, verifica hospedagem em nuvem e remove a identidade, sem gravar clientes no Firestore.
