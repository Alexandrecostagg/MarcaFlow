# Contribuindo

Use branches `codex/…`, commits claros e mudanças verificáveis. Não inclua senhas, contas de serviço, chaves privadas, carteiras reais ou cópias de clientes no Git.

## Ambiente

Node.js 22.22.2+ ou 24.15+, npm, Python 3.9+ e Java 21. Execute `npm ci` com o lockfile versionado.

```sh
npm run check
npm run test:rules
python3 -m unittest discover -s tests -p 'test_*.py'
node scripts/security-check.js
npm audit --audit-level=high
```

Os testes de regras usam `demo-marcaflow` no emulador. Não substitua esse ID pelo projeto de produção. Fixtures devem ser sintéticas. Um teste que verifica apenas uma mensagem ou um import não comprova fluxo de usuário; acrescente regressões para perda de dados, isolamento e falhas reais.

`npm run dev` inicia o servidor local. Para testes autenticados no navegador, configure Firebase de homologação e use contas sintéticas. Confira formulários, teclado, mobile/desktop, reconexão, troca de conta e restauração.

## Pull requests

Explique o problema, a mudança de comportamento, a validação e limitações relevantes. Mudanças em persistência precisam preservar dados anteriores e incluir um caminho de recuperação. O status “Sincronizado” exige confirmação remota.

A publicação ocorre explicitamente na main após os checks e validação de homologação. O deploy não pode ser declarado bem-sucedido se as etapas foram puladas ou se o commit/hash publicado não corresponde ao build.

As dependências são de desenvolvimento/validação. O Firebase web vem de URLs oficiais fixadas no código. Overrides de gRPC e WebSocket corrigem alertas transitivos nas ferramentas; revalide emulador e empacotamento ao alterá-los. Não use `npm audit fix --force` para resolver alertas com downgrade incompatível. Avisos moderados transitivos remanescentes devem ser avaliados junto das versões mantidas pelos fornecedores.
