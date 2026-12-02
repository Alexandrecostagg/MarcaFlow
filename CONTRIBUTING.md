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

As dependências são de desenvolvimento/validação. O Firebase web vem de URLs oficiais fixadas no código. Overrides de gRPC e WebSocket corrigem alertas transitivos nas ferramentas.

Em 02/12/2026, a instalação com o lockfile vigente passou, mas `npm audit` reportou 18 vulnerabilidades (13 moderadas e cinco altas). Os alertas altos vêm de `tar` e se propagam pela cadeia Firebase CLI/node-gyp. O pin `tar@7.5.21` não é uma solução para os avisos atuais. A CI da main aprovada em 01/12/2026 é evidência histórica e não substitui uma auditoria nova.

As versões atuais consultadas no registro oficial foram Firebase CLI 15.37.0 e node-gyp 13.1.0; ambas ainda declaram tar 7. O tar 8.0.5 está disponível, mas a [migração para tar 8](https://github.com/isaacs/node-tar/releases/tag/v8.0.0) removeu os streams Node usados pelo caminho de download/extração do node-gyp. Não substitua o override apenas para fazer a auditoria passar. A correção exige consumidores compatíveis ou uma adaptação mantida e validada.

Antes de aceitar uma mudança nessa cadeia: conferir instalação limpa, extração dos headers pelo node-gyp sem depender apenas de binários pré-compilados, emuladores Auth/Firestore, lint, testes, build e auditoria. Preserve `npm audit --audit-level=high` e as proteções de integração/publicação. Não use `npm audit fix --force` para resolver alertas com downgrade incompatível. Reavalie os alertas moderados separadamente, com as versões suportadas pelos fornecedores.
