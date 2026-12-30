# MarcaFlow — Gestão de marcas INPI

Aplicação para organizar clientes, processos de marcas, prazos, movimentações da RPI e lançamentos financeiros.

## Infraestrutura

- **Site e API:** Cloudflare Pages, projeto `marcaflow`, [versão pública](https://marcaflow.pages.dev).
- **Login e banco:** Firebase Authentication e Cloud Firestore, projeto `marcaflow-inpi`.
- **Monitor RPI:** Alarme persistente do Cloudflare a cada 30 minutos e SQLite FTS5 persistente em nuvem. A implementação Python e a cópia local continuam disponíveis para desenvolvimento e retorno.
- **Índice INPI em nuvem:** Pages → binding `INPI_INDEX` → Worker privado `marcaflow-inpi-cloud` → SQLite persistente do Cloudflare. Consultas e atualização da RPI funcionam sem o Mac; exigem login Firebase e credencial de serviço.
- **Busca por CNPJ e comparação:** em Busca de marcas, descubra processos de qualquer CNPJ válido na consulta pública do INPI, sem cadastro prévio. A descoberta continua em nuvem com limites gratuitos; titular, situação, andamento, vigência, fontes e cobertura aparecem nos resultados. Em **Investigação de marcas**, compare de 2 a 6 empresas, filtre a linha do tempo por empresa, marco e processo e confira os critérios de prioridade. Recupere por 24 horas um relatório automático em PDF e HTML com imagens oficiais, distinguindo fabricante, titular e processos de terceiros citados nos despachos. [Operação, limites e atualização](ops/INPI-CNPJ.md).
- **Central da RPI** — Ative o acompanhamento em Alertas ou diretamente na investigação. Consulte novos pedidos, movimentações, citações, nomes semelhantes e vigências por conta, mesmo depois de fechar o navegador. [Como usar e limites](ops/INPI-CNPJ.md#monitoramento-contínuo-e-central-da-rpi).
- **Render:** não há serviço ou configuração do Render identificado neste repositório. Não é necessário migrar o banco para trabalhar neste plano.

## O que está implementado

| Recurso | Comportamento |
|---|---|
| Clientes, processos e documentos | Cadastro, edição e exclusão. Clientes, processos e documentos paginados em 25 itens, busca, filtros combinados, referências/links externos validados e histórico de RPI/financeiro no detalhe do processo. Não há upload binário de anexos. |
| Persistência | Cache por conta, fila durável por aba, reconexão mesmo sem novas edições, atualizações adiadas durante formulários, revisão transacional e detecção de conflito. “Sincronizado” exige confirmação do servidor e gravação recuperável local. |
| Financeiro | Honorários, faturas com múltiplos itens, GRUs (pendentes com vencimento opcional e alertas, ou pagas mediante ação explícita e data), despesas e filtros por tipo/status/busca, preservando lançamentos antigos sem reclassificação. |
| RPI e Agenda | Importação de XML/relatório JSON (extraindo `<texto-complementar>`), histórico de edições importadas, movimentações paginadas em 25 itens com filtros, identificação de despachos e deduplicação. Suporte ao serviço próprio [services/inpi-index](services/inpi-index/README.md) (`/api/inpi-monitor`) com vigília da RPI, detecção de colidências e resumo pela IA. Visão Geral, Agenda e Alertas reúnem prazos internos, legais e GRUs pendentes com configuração de canais/antecedência/escopo. |
| Petições template | 6 modelos completos (`Manifestação à Oposição`, `Recurso contra Indeferimento`, `Resposta a Exigência`, `Desistência de Oposição`, `Cessão de Direitos` e `Contrato de Licenciamento`) com pré-preenchimento opcional por processo da carteira. |
| Busca e anterioridade | Comparação heurística com a carteira da conta e consulta autenticada ao índice próprio SQLite FTS5 por conexão privada (`/api/inpi-search`). A consulta cobre as edições importadas; a pesquisa complementar no `pePI` oficial é registrada em Disponibilidade. |
| Taxas/GRU | Seletor direto de processo e serviço (registro/renovação), estimativa pela tabela vigente, link para o e-INPI/ia-Marcas e atalho para lançar GRU pendente no Financeiro. A emissão e o pagamento ocorrem nos portais oficiais do INPI; o HTML exportado é um resumo. |
| Portal do cliente e relatórios | Cópia dos campos operacionais selecionados, link aleatório de 256 bits, validade de 24 horas e revogação pelo detalhe do processo ou card do cliente. Relatório HTML por processo e resumo consolidado por cliente. Sem CPF/CNPJ, contatos, notas ou financeiro no link público. |
| IA | Função autenticada `/api/agent`, com fontes locais e fallback quando o provedor não está configurado. |
| Recuperação | Backup completo, sete cópias locais válidas por conta, exportação e ferramentas de criptografia/restauração com recibo SHA-256. |

A sincronização automática com e-Marcas **não está conectada**. O sistema não emite guias de pagamento nem protocolos oficiais. A comparação de nomes não representa probabilidade de deferimento ou parecer jurídico.

## Desenvolvimento

Requer Node.js **22.22.2+**, npm, Python 3.9+ e Java 21 para o emulador.

```sh
npm ci
npm run dev
npm run test:toolchain
npm run check
npm run test:rules
npm run test:auth
python3 -m unittest discover -s tests -p 'test_*.py'
```

O servidor local fica em `http://127.0.0.1:3000`. Os testes do Firestore usam exclusivamente o projeto fictício `demo-marcaflow`, na porta 8088, sem gravar dados de produção. A interface em modo local não exige conta.

Para conferir o login com dados sintéticos, execute `npm run dev:emulators` e, em outro terminal, `npm run dev:homologation`. Abra `http://127.0.0.1:3400/?emulator=1`. Somente essa seleção explícita em loopback troca a configuração para o projeto fictício; não há fallback para produção. O Auth local usa a porta 9099. `npm run test:auth` valida duas sessões, duas contas, sincronização, isolamento, expiração/revogação do portal e saída.

`npm run build` valida sintaxe, ligação dos módulos e arquivos referenciados, e gera `public/build-info.json` com commit e hash do código. Não é uma mensagem de sucesso fictícia.

## Dados existentes e sincronização

O cache anterior (`marcaflow-v1`) e o financeiro antigo são preservados. O aviso **Exportar dados anteriores** permite baixar a carteira e restaurá-la explicitamente na conta correta. O sistema não atribui dados antigos ou do modo local à próxima pessoa que entrar.

Edições são salvas primeiro no cache da conta e enviadas em sequência. Falhas de rede mantêm a fila no dispositivo. Se a gravação local falhar, **Não salvo** informa que a tentativa está apenas na memória da página: exporte antes de fechar, recarregar ou sair. Após liberar o armazenamento, **Tentar salvar novamente** recupera a gravação, inclusive sem login. Em conflito, a edição local permanece preservada; o botão **Carregar versão da nuvem** baixa uma cópia antes de substituir o estado local. Exporte os dados antes de limpar o navegador ou trocar de dispositivo com gravações pendentes.

A recuperação após desconexão restabelece a escuta remota. Respostas antigas não substituem revisões mais novas, e atualizações recebidas durante uma edição são aplicadas após o fechamento do formulário quando não houver conflito. Trocar de conta limpa essa fila remota. Falhas de permissão ou de armazenamento interrompem a repetição automática até nova tentativa explícita.

Contas antigas no formato `v1` continuam ocupando um único documento Firestore com limite preventivo de 900 KB por workspace. Carteiras maiores podem ser migradas explicitamente para o formato `v2` (manifesto em `principal` + subcoleções por entidade + cache local expandido em IndexedDB), mantendo o teto de 900 KB por documento individual, download prévio automático de backup e escrita incremental por *diff*.

As listas de Clientes e Processos exibem 25 itens por página. A busca consulta toda a carteira; em Processos, preserva os filtros de status, etapa e classe e retorna à primeira página dos resultados. O seletor de página permite acesso direto ao final da lista. Paginar a interface não altera o documento nem reduz leituras do Firestore. `npm run benchmark:portfolio` reproduz o ensaio sintético descrito em [GUIDE.md](GUIDE.md).

## Publicação

A CI executa lint, testes, build, testes Python, regras no emulador, auditoria de dependências e verificação de segredos/CSP. A `main` exige PR e quatro checks do GitHub Actions: qualidade em Node 22/24, regras Firestore e segurança. A proteção também vale para administradores, bloqueia force push/exclusão e exige a branch atualizada. A publicação é uma ação explícita via `workflow_dispatch`, na `main`, com o ambiente `production`.

Pushes em `main`, `develop` e `codex/**`, além de PRs para `main`/`develop`, disparam a qualidade. Use `gh workflow run ci-cd.yml --ref <branch> -f deploy=false` se uma integração não gerar eventos. Confira os quatro checks no SHA atual antes de mesclar; o monitor de produção também reprova se eles estiverem ausentes, pendentes ou falhando.

Credenciais necessárias no GitHub: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `FIREBASE_SERVICE_ACCOUNT`. Valores ausentes interrompem a publicação. Nunca coloque a conta de serviço no código, no frontend ou no Git.

Alternativamente, `npm run deploy:local` usa as sessões já autenticadas de Firebase CLI e Wrangler no computador do operador, exige checkout limpo na `main` e executa as mesmas verificações, incluindo autenticação no emulador. Essa opção é bloqueada na CI. Não exige criar credenciais permanentes para esta publicação.

O deploy aplica as regras, publica os assets/funções e confere a versão em `/build-info.json` e a liveness em `/api/health`. Esse endpoint não comprova acesso ao banco nem disponibilidade do provedor de IA. A validação autenticada de homologação continua necessária antes de liberar usuários reais.

O PR de passkeys é uma evolução separada: está desabilitado e requer RP ID/origens, credencial do Worker e testes de recuperação. Não faz parte do fluxo de login desta branch.

Consulte [GUIDE.md](GUIDE.md) para recuperação, homologação e pendências operacionais, e [CONTRIBUTING.md](CONTRIBUTING.md) para os checks.

## Continuidade operacional

O workflow `MarcaFlow production monitor` agenda verificações a cada 30 minutos, sujeitas aos atrasos do GitHub Actions. Confere os endpoints públicos e, com o token temporário do próprio workflow, os quatro checks de qualidade do commit atual. `npm run monitor:production` executa somente a conferência HTTP, sem credenciais. Não mede readiness do banco nem o sucesso do backup.

O catálogo SQLite persiste em um Durable Object do Cloudflare, com limites internos independentes do plano contratado. Um alarme persistente consulta novas RPIs a cada 30 minutos e importa em sequência, com confirmação atômica por edição. A carga histórica preenche lacunas em nuvem, preserva os dados mais recentes e pausa até a renovação diária se precisar preservar a franquia. Os processos são agrupados em blocos comprimidos, preservando registros e despachos individuais. [Arquitetura, limites, implantação e retorno](services/inpi-index/README.md).

No macOS, `zsh instalar_agendamento_macos.sh` instala somente o monitor HTTP complementar e desativa API/vigília/túnel legados quando o modo nuvem está configurado. Preserva banco, carteira e credenciais locais. `--local-index` é uma opção explícita de desenvolvimento/retorno; não é necessária ao site público. A cópia antiga permanece em `~/Library/Application Support/MarcaFlow/rpi/data/inpi-index.db`.

O monitor inclui `/api/inpi-health`, que comprova a autenticação da origem e a prontidão do índice sem expor processos ou informações do Mac. A publicação exige essa verificação além do commit/hash. `node scripts/smoke-inpi-live.mjs --execute` valida uma busca real com uma identidade Firebase sintética temporária, removida ao final; não grava dados de clientes no Firestore.

A transferência privada ao R2 está preparada em `npm run backup:upload -- --input copia.mfbak`: o padrão é simulação; `--execute` exige o destino dedicado autorizado. Faz download completo e verifica SHA-256 antes de publicar o recibo. A política de backup diário vem desativada em `ops/backup-policy.example.json`; chave privada fica fora do gerador. Retenção está em simulação, sem exclusão automática. Consulte o GUIDE para ativação, dependência do Mac, custos e limites do monitoramento.

Em 01/12/2026, o responsável escolheu **manter apenas a cópia manual local**. Nenhum bucket do MarcaFlow ou envio remoto de backup foi criado, e o backup diário permanece desativado.

## Fontes oficiais

- [Tabela de retribuições de marcas consultada em 01/12/2026](https://www.gov.br/inpi/pt-br/servicos/marcas/NovaTabeladeRetribuiesINPI_MARCAS_Final_20_dez_25.pdf).
- [Orientações oficiais para GRU e etapas do pedido](https://www.gov.br/inpi/pt-br/plataforma-integrada-de-atendimento/logica-dos-servicos).
- [Portal da RPI](https://revistas.inpi.gov.br/rpi/), [ia-Marcas](https://servico.marcas.ia.inpi.gov.br) (Portaria Normativa INPI/PR nº 106/2026) e [Manual de Marcas](https://manualdemarcas.inpi.gov.br/projects/manual/wiki/Manual_de_Marcas).
- [Transações do Firestore](https://firebase.google.com/docs/firestore/manage-data/transactions) e [testes de regras](https://firebase.google.com/docs/rules/unit-tests).

Confira sempre as fontes vigentes antes de cumprir prazos, emitir taxas ou tomar uma decisão processual.

Licença MIT — [LICENSE](LICENSE).
