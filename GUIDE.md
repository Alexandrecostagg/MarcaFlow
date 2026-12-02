# Operação, homologação e recuperação

## Fluxo diário

1. Entre na conta correta, ou trabalhe conscientemente em **Modo local**.
2. Cadastre o cliente e o processo; informe classes, situação e próxima ação.
3. Para importação, use o CSV descrito em `importacoes/INSTRUCOES-COLETA-CARTEIRA.md`. Um arquivo inválido não aplica uma carteira parcialmente importada.
4. Importe XML oficial em **Monitor RPI**, ou o JSON do monitor Python. Reimportar um despacho não o duplica; publicações antigas não regridem o status mais recente.
5. Confirme a publicação no PDF oficial. Prazos sugeridos por código/nome de despacho exigem revisão humana.
6. Use **Financeiro** para lançamentos e **Exportar dados** para baixar uma cópia completa. Metadados de documentos não incluem os arquivos originais.

## Indicador de sincronização

- **Modo local:** dados pertencem ao modo local deste navegador.
- **Carregando conta:** aguarde antes de editar.
- **Alterações pendentes / Salvando:** existe uma cópia local; a confirmação remota ainda não terminou.
- **Sincronizado:** o servidor confirmou a revisão, ou a carteira remota foi carregada.
- **Sem sincronização:** verifique acesso/conexão e use **Tentar sincronizar**. A fila permanece no dispositivo.
- **Conflito de versões:** exporte as alterações locais, carregue a versão da nuvem e reintroduza conscientemente o que faltar. Não há sobrescrita automática do trabalho de outro dispositivo.
- **Não salvo:** o navegador recusou a gravação. A tentativa e os campos permanecem na memória desta página. Exporte os dados antes de fechar, recarregar ou sair; essa tentativa ainda não é uma cópia recuperável no disco. Libere espaço e use **Tentar salvar novamente**, também disponível no modo local. Em um diálogo, feche o formulário para acessar o botão; o rascunho continua em memória. Novas tentativas no mesmo formulário reutilizam o registro. Importação de carteira e restauração revertem integralmente quando falham.

O cache e as cópias automáticas são separados por UID. Cada aba mantém sua própria fila pendente; alterações de outra aba não sobrescrevem esses rascunhos. Rascunhos de abas encerradas podem ser exportados pelo aviso de recuperação da conta. Sair encerra a assinatura remota, limpa os formulários e retira da memória a carteira autenticada; o cache da conta permanece para recuperação posterior. Isso não protege dados locais contra alguém que tenha acesso ao perfil/disco do navegador. Use perfis de sistema separados em dispositivos compartilhados.

Se a primeira leitura falhar por conexão, a sessão tenta recuperá-la mesmo sem novas edições e restabelece a escuta das alterações. As tentativas usam espera crescente de 3 até 30 segundos enquanto a página permanece aberta; o navegador pode adiar temporizadores em segundo plano. Erros de permissão/autenticação, conflito ou armazenamento local interrompem a repetição automática. Resolva a causa e use **Tentar sincronizar**.

Uma atualização recebida durante formulário aberto ou salvamento fica guardada para aplicação posterior. Ao terminar a edição, a versão mais recente é aplicada quando for seguro; havendo rascunho local concorrente, ele é preservado e o sistema informa conflito. Respostas antigas não reduzem uma revisão já confirmada. Trocar de conta descarta a atualização adiada e invalida callbacks da sessão anterior. Se o servidor confirmar uma gravação mas o cache falhar, o estado só volta a **Sincronizado** após uma tentativa que também confirme a cópia recuperável local.

A rotina restabelece assinaturas encerradas por erro transitório, conforme o [ciclo de vida das escutas do Firestore](https://firebase.google.com/docs/firestore/query-data/listen#handle_listen_errors). Falha de permissão requer intervenção e não cria um ciclo de requisições negadas.

Para reproduzir uma falha sem preencher fisicamente o disco, execute `PORT=3700 npm run dev:homologation -- --storage-qa` e abra `http://127.0.0.1:3700/?emulator=1`. O painel permite bloquear/liberar gravações do workspace e apresenta os alertas dentro da página. Use somente dados sintéticos no modo local. O servidor exige emuladores e redireciona HTML para essa configuração fictícia; o diagnóstico fica fora de `public/` e não é publicado.

Validação de reconexão em 01/12/2026: quatro falhas foram reproduzidas antes da correção. Doze regressões adicionais cobrem ordem de revisões, retomada sem edição, formulários, gravação em andamento, troca de conta, permissão e falha do cache. No teste autenticado com SDK, desativar a rede provocou a falha inicial; reativá-la recuperou a leitura/escuta e uma revisão adiada foi aplicada após encerrar a edição, sem novo evento. No navegador com conta sintética, uma segunda sessão atualizou o cliente enquanto o formulário estava aberto: o rascunho permaneceu e, após cancelar, a versão remota apareceu automaticamente, sem recarregar e sem erros de console. Os testes encerram clientes e emuladores descartáveis; não alteram documentos de produção.

Os dados antigos não tinham identificação confiável de proprietário. O botão **Exportar dados anteriores** baixa a versão anterior e o financeiro antigo, sem removê-los. Restaure esse arquivo somente na conta escolhida pelo responsável.

## Compartilhamento

No detalhe do processo, **Compartilhar acompanhamento por 24h** cria uma cópia dos processos do cliente. O link é uma credencial de leitura: envie-o apenas ao destinatário pretendido. Ele não contém CPF/CNPJ, contatos, notas privadas, documentos ou financeiro. Alterações posteriores exigem um novo link. **Revogar links do cliente** encerra os links registrados; todos também expiram no servidor.

## Backup e recuperação

**Decisão do responsável em 01/12/2026:** manter somente a cópia manual local. Não criar o bucket R2, não enviar os backups à nuvem e não ativar o backup diário. As ferramentas e os exemplos abaixo permanecem disponíveis para eventual mudança de escopo; a política vem desativada. A cópia e a chave continuam no mesmo Mac, em diretórios separados.

As sete cópias locais válidas são convenientes para recuperação rápida; ficam no mesmo dispositivo. Em 01/12/2026 foi autorizada e criada uma cópia manual completa do Firestore e das regras, criptografada em `Documents/Backups/MarcaFlow`, com chave privada separada em `Documents/Chaves_Recuperacao/MarcaFlow`. O recibo foi lido de volta e a recuperação foi comprovada no emulador: dois documentos conferidos, uma carteira aberta pelo adaptador da aplicação e regras anteriores incluídas. O ensaio levou 855 ms após o início do script; não mede o tempo de recuperação de toda a operação. Essa cópia local não protege contra perda do computador. Cópia fora do dispositivo e rotina recorrente foram adiadas por decisão do responsável.

As ferramentas abaixo recebem o JSON exportado pela aplicação. Elas não exportam automaticamente toda a base Firestore de uma organização, os usuários do Firebase Auth nem arquivos externos. O script de criptografia usa somente a chave pública. A chave privada deve ficar fora do projeto, do gerador e do destino das cópias, com uma cópia independente para recuperação.

```sh
# Gerar as chaves em local seguro, fora do repositório; guardar a privada independentemente.
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out privada.pem
openssl pkey -in privada.pem -pubout -out publica.pem

# O nome de saída deve ser único. O arquivo nunca é sobrescrito.
npm run backup -- --input exportado.json --public-key publica.pem --out copia-2026-12-01.mfbak

# Ensaio isolado: verificar recibo, autenticação criptográfica e formato.
node scripts/restore-backup.js --input copia-2026-12-01.mfbak --private-key privada.pem --out restaurado.json
```

A cópia usa AES-256-GCM, chave envolvida com RSA-OAEP-SHA256 e recibo SHA-256 lido de volta após a gravação. Em transferência para outro destino, confira novamente o arquivo e o recibo baixados. O agendamento externo não está ativado.

Para a base completa, `node scripts/backup-firestore.js --public-key publica.pem --out nome-unico.mfbak` usa a sessão Firebase CLI existente e lê todas as coleções/subcoleções com paginação em um único `readTime`, incluindo documentos sem pai materializado. Guarda as regras anteriores na mesma cifra, sem arquivo intermediário em claro. Limites preventivos: 5.000 documentos e 5 MB de conteúdo descomprimido; excedê-los interrompe a cópia. Não inclui usuários do Firebase Auth nem anexos externos.

O ensaio completo exige o emulador em `127.0.0.1:8088`: `firebase emulators:exec --only firestore --project demo-marcaflow "node scripts/verify-firestore-recovery.js --backup copia.mfbak --private-key privada.pem"`. O script confere recibo, autenticação criptográfica, restaura os campos, compara cada documento e abre carteiras pelo adaptador da aplicação com as regras novas. Só aceita o emulador local e apaga os dados descartáveis ao terminar. Nunca restaura produção.

Para o ensaio da aplicação: abra um perfil descartável em modo local, restaure `restaurado.json` e confira clientes, processos, documentos referenciados, movimentações e financeiro. Bloqueie compartilhamento, login de produção e integrações reais durante esse ensaio. Remova os temporários em claro e encerre o ambiente descartável ao concluir. Registre tamanho, duração, cobertura e perdas aceitáveis; os testes sintéticos não estabelecem RPO/RTO de produção.

### Cópia privada no R2 e agendamento local

O destino preparado é o bucket dedicado `marcaflow-backups`, na mesma conta Cloudflare do site, sem domínio público, r2.dev ou binding na aplicação. Em 01/12/2026 o R2 já estava habilitado na conta, mas esse bucket não existia. A criação e o envio dependem da autorização para o destino; nenhum bucket de outro projeto é reutilizado.

`npm run backup:upload -- --input copia.mfbak` apenas confere a cifra/recibo e apresenta a simulação. A opção `--execute` envia o arquivo criptografado com nome único, baixa a cópia inteira, compara tamanho/SHA-256, publica o recibo somente após essa conferência e lê o recibo de volta. JSON em claro, cópia de outro projeto e cifra inconsistente são recusados. A chave privada nunca é parâmetro dessa rotina. Após o sucesso, um arquivo local `.uploaded.json` registra a transferência, sem dados de clientes.

`ops/backup-policy.example.json` e `ops/br.com.marcaflow.backup.plist.example` preparam uma execução diária às 03h15. A política vem desativada. Após autorização de destino, frequência e custo, copie a configuração para fora do Git, ajuste os caminhos e instale o LaunchAgent com o Node existente. O `launchd` usa o fuso do Mac: confira que corresponde a Belém. O Mac precisa estar disponível e conectado; tarefas durante suspensão podem ser executadas ao despertar. As sessões Firebase CLI/Wrangler devem continuar válidas. Uma trava impede execuções simultâneas; após interrupção abrupta, confira o processo antes de remover a trava.

O gerador `scripts/run-scheduled-backup.js --config /caminho/backup-policy.json` só usa a chave pública, exporta Firestore/regras e transfere ao R2 com download e hash conferidos. A política preserva pelo menos sete cópias válidas e 30 dias. A limpeza está **somente em simulação**: nenhuma cópia é apagada automaticamente; o histórico pode crescer além de 30 dias. Não há uma trava de faturamento no script. A [franquia e cobrança do R2](https://developers.cloudflare.com/r2/pricing/) são compartilhadas na conta; não prometa custo zero por causa do tamanho deste projeto.

`node scripts/backup-status.js --directory /caminho/Backups/MarcaFlow` detecta recibo ausente, arquivo corrompido e cópia com mais de 30 horas, sem precisar de conexão Firestore ou chave privada. O campo `remoteReceiptRecorded` significa que há registro local de uma transferência verificada; não comprova presença atual do objeto no R2. Esse verificador não é um monitor externo e não envia alertas. A simulação de retenção preserva sete cópias válidas mesmo após uma interrupção longa; não é inventário completo do bucket e não autoriza exclusões remotas.

### Monitor independente do site

O workflow `MarcaFlow production monitor` no GitHub Actions executa nos minutos 17 e 47 de cada hora, além de permitir execução manual. Não depende do Mac, do Cloudflare para executar o verificador, de credenciais Firebase nem da chave privada. Confere a página, `/api/health`, formato do build e rejeição HTTP 401 do agente sem login, com timeout de dez segundos por requisição. Falha de HTTP, timeout, erro de formato ou quebra da barreira de autenticação reprova a execução. Só registra estados/tempos, sem corpo das respostas.

O histórico de falhas fica no Actions. Não há envio personalizado de e-mail/WhatsApp; notificações dependem das preferências do titular no GitHub e a entrega não foi comprovada. O workflow verifica liveness e endpoints públicos, sem afirmar readiness do Firestore/IA ou situação do backup. O [agendamento do GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) pode atrasar ou ser desativado após 60 dias sem atividade em repositórios públicos; não é uma garantia de disponibilidade contínua. Não usa artifacts nem dependências npm, e [execuções em repositórios públicos não têm minutos faturáveis](https://docs.github.com/en/actions/how-tos/monitor-workflows/view-job-execution-time).

## Homologação e retorno

A CI usa os emuladores Auth/Firestore `demo-marcaflow`. Para homologação autenticada no navegador, execute `npm run dev:emulators` e `npm run dev:homologation`, e abra `http://127.0.0.1:3400/?emulator=1`. Sem a flag explícita o frontend mantém a configuração Firebase existente. Não use credenciais reais no emulador. O modo isolado é bloqueado fora de loopback.

Antes de publicar: conferir a cópia criptografada e seu ensaio isolado, validar contas e sessões independentes, revisar o diff e executar a publicação controlada. Em 01/12/2026 passaram os testes com SDK Auth/Firestore real contra os emuladores: duas sessões, duas contas, escuta remota, isolamento, portal e saída. No navegador, com conta sintética, foram confirmados login, cliente/processo, financeiro persistente após reload e limpeza ao sair, sem erros de console. Isso não mede disponibilidade remota ou recuperação de identidade Firebase Auth. O deploy falha se a autenticação estiver indisponível ou se a versão live não corresponder ao build.

Retorno: preservar os caches e filas pendentes; selecionar o commit anterior e suas regras; avaliar compatibilidade dos dados antes de reverter. Nunca restaurar um JSON sobre produção como tentativa de conserto sem identificar proprietário e alterações posteriores. A migração do cache é não destrutiva; a chave antiga não foi removida.

## Estado das frentes operacionais

| Frente | Evidência e pendência |
|---|---|
| Banco e recuperação | Firestore Standard em `southamerica-east1`, free tier; PITR desativado e retenção de versões de 1h conferidos via API. Cópia completa local criptografada e ensaio real comprovados em 01/12/2026. Cópia fora do computador e rotina recorrente pendentes. |
| Arquivos e chaves | A aplicação registra metadados; anexos originais externos e chaves administrativas exigem inventário do responsável. Chaves de ensaio não são chaves de produção. |
| Homologação | Auth/Firestore locais com projeto fictício, SDK com duas contas/sessões e navegador autenticado validados. Não foi criado projeto remoto adicional. |
| Monitoramento | Monitor HTTP independente ativo no Actions com quatro probes e timeout; primeira execução externa aprovada em 01/12/2026. Verificador local de recibos sem chave privada e retenção em simulação. Notificação entregue não foi comprovada. O monitor HTTP não acompanha backups. |
| Publicação | Primeira publicação controlada em 01/12/2026 (`1eabd8d`, PR #2), seguida de melhorias validadas. A versão live é conferida por commit/hash em `/build-info.json`; regras comparadas com o checkout. Main protegida com quatro checks obrigatórios. Publicação local explícita disponível; CI não tem segredos de deploy configurados. Deployment anterior registrado para retorno. |
| Continuidade | Fila sobrevive a falhas e recarregamentos; cache é por conta. Dispositivo, autenticação, região/plano e conexão continuam dependências da operação. |
| Acessos e incidentes | Regras por proprietário, logs anexados à transação, links revogáveis e expiração. Recuperação/MFA administrativo e responsável por incidentes ainda precisam ser confirmados. |

## Cobertura da modernização

- Componentes/responsividade: listas de Clientes/Processos com 25 itens por página, seletor direto de página e controles com foco preservado. Teclado e largura de 390 px conferidos no navegador, sem transbordamento horizontal na lista de clientes. Novas abas/accordions/container queries não são necessários para esses fluxos.
- Modais/ajuda: mantidos os dialogs nativos; formulários são limpos na troca de conta. Não foram introduzidos popovers ou dependências de posicionamento.
- Desempenho: paginação reduz o DOM das listas; contagens de processos por cliente e busca de titulares usam índices temporários reconstruídos por renderização, sem cache compartilhado entre contas. Há comparação sintética abaixo. Não há medição comparável de INP/LCP/CLS em produção, portanto não há promessa de melhoria de Core Web Vitals.
- Segurança/autenticação: isolamento, conflitos, validação de tokens/payloads, portal e CSP de scripts testados no escopo local/emulador. Passkeys permanecem opcionais no PR #1, sem ativação nesta entrega.

### Ensaio das listas em 01/12/2026

`npm run benchmark:portfolio` usa 500 clientes e 1.000 processos sintéticos, com 313.016 bytes no arquivo de exportação. SHA-256 da fixture: `c6fd996de0549efdc52c535250bda18e2d833922bf161152b1aa9b40a3c7afc2`. Foram cinco amostras após aquecimento em cada tela, na mesma máquina, com Node 22.23.4/JSDOM 31.0.1. Mede JavaScript e construção do DOM síncrona, sem layout/pintura, rede ou controle da carga de CPU do sistema. É ensaio de laboratório, não medição de INP/LCP/CLS ou p95 dos usuários.

| Lista | Mediana anterior | Mediana final | Itens no DOM antes/depois | Elementos no conteúdo antes/depois |
|---|---:|---:|---:|---:|
| Clientes | 79,04 ms | 15,03 ms | 500 / 25 | 6.507 / 361 |
| Processos | 179,67 ms | 18,24 ms | 1.000 / 25 | 13.040 / 413 |

No navegador, a mesma fixture permitiu navegar pelo teclado e acessar diretamente a página 40 dos processos e a página 20 dos clientes. Status/etapa/classe continuaram selecionados ao buscar; a linha correta foi exibida. Em 390 px, controles de clientes couberam na largura e mantiveram foco após trocar de página. Não houve erros de console. Os testes de regressão cobrem alcance de todos os registros sem duplicação, resultado vazio, exclusão na última página, filtros preservados após atualização, contagem completa por cliente e visibilidade dos novos cadastros. A paginação não altera o formato do workspace nem o limite de 900 KB.

## Próximas decisões

O responsável escolheu manter backup manual local em 01/12/2026; destino externo e recorrência foram adiados. Permanecem a definição de responsável/canal de incidentes e metas de RPO/RTO. Para carteiras acima de 900 KB, planejar migração por entidade com compatibilidade e restauração comprovadas. A integração automática com o INPI depende de uma interface oficial confirmada; o fluxo atual é RPI e consulta assistida.

## Plano de trabalho local — 02/12/2026

A cópia de desenvolvimento fica em `D:\Documents\Projetos\MarcaFlow`. A base verificada é `main`, commit `55a4600`. Trabalhar em branches `codex/…` e manter as etapas revisáveis. A prévia desta sessão usa `http://127.0.0.1:3010`; em novas sessões, iniciar o servidor explicitamente. O trabalho local não representa uma publicação.

| Ordem | Trabalho | Critério de conclusão |
|---|---|---|
| 1 | Estabilizar ferramentas e dependências | Instalação limpa, consumidores compatíveis com tar corrigido, extração real de headers, emuladores e auditoria sem alertas altos. Manter os checks obrigatórios. |
| 2 | Revisar recuperação de salvamento do PR #7 | Validar falha de quota, aviso de dados somente em memória, nova tentativa sem duplicação, exportação, reload após recuperação, concorrência e isolamento entre contas. Completar o ciclo no navegador com dados sintéticos. |
| 3 | Validar os fluxos de uso | Cadastro/edição/exclusão de clientes, processos e financeiro; paginação e filtros; importação RPI repetida; exportação/restauração completa; teclado e tela móvel. Corrigir falhas com regressões pertinentes. |
| 4 | Preparar integração | Diff revisado e checks locais/GitHub aprovados, incluindo regras e autenticação. Definir a publicação explicitamente depois da homologação. |

**Situação inicial:** instalação, lint, testes JavaScript, três testes Python, build e verificação estática de segredos/scripts passaram na main em Windows com Node 24.15.0. Os emuladores não foram executados nesta sessão. A auditoria atual reprovou com 18 vulnerabilidades; a análise e o cuidado de compatibilidade estão em CONTRIBUTING.md. Nenhuma dependência foi trocada nesta etapa.

O PR #7 permanece separado da main e bloqueado para integração pela auditoria. A revisão funcional pode avançar localmente enquanto a correção das ferramentas permanece pendente. O PR #1 de passkeys continua sendo uma evolução separada, sem ativação prevista neste plano.

Manter a decisão existente de backup manual local. Usar contas e carteiras sintéticas nas validações; preservar os dados e caches existentes. Integração automática com INPI, mudança de modelo do Firestore e novas funcionalidades entram em um próximo ciclo, após validar a base e definir a prioridade com o responsável.

### Resultado da revisão local do PR #7

Em 02/12/2026, a branch `codex/revisao-storage` foi criada a partir de `origin/codex/local-storage-recovery` (`1f310e2`), preservando o plano e o diagnóstico de dependências em commits locais. A revisão confirmou o ciclo no navegador: bloquear a gravação, tentar cadastrar um cliente sintético, manter os campos do formulário, fechar o modal, liberar armazenamento, tentar salvar novamente e recarregar. O cadastro permaneceu único e recuperável. Uma segunda rodada confirmou a recuperação de uma edição existente.

Foi corrigido o nome acessível do botão de recuperação: em estado “Não salvo”, leitores de tela agora recebem “Tentar salvar novamente”, acompanhando o texto visível. O teste existente reproduziu a falha antes da correção e passou depois. O cache do service worker foi atualizado para v12.

O teste adicional com SDK Auth/Firestore real contra `demo-marcaflow` confirmou que a falha de quota mantém o rascunho exportável sem enviar a tentativa, a recuperação avança exatamente uma revisão, outra sessão autenticada lê um único cadastro e a reabertura com o cache recuperado mantém os mesmos dados.

Validação desta revisão: lint; 23 verificações do runner legado; 67 testes Node; build; seis testes de regras Firestore; seis testes de autenticação/homologação; três testes Python; verificação estática de segredos/scripts; `git diff --check`. A inspeção no navegador usou modo local, seleção explícita de emuladores e somente dados sintéticos. O cenário autenticado foi validado pelo SDK nos testes automatizados, sem alegar inspeção visual autenticada.

A auditoria de dependências continua reprovada conforme o diagnóstico acima. Esta revisão não integra o PR nem publica a aplicação; a validação funcional não elimina esse bloqueio.


### Estabilização das ferramentas validada localmente

Na branch codex/estabilizacao-toolchain, tar 8.0.5 e a adaptação upstream do node-gyp fixada por SHA passaram em instalação limpa (837 pacotes), cinco testes de ferramentas, lint, 23 verificações legadas, 67 testes Node, seis testes Firestore, seis Auth/homologação, três Python, build e verificação estática. A auditoria passou no limiar alto: zero alertas altos/críticos e 14 moderados remanescentes. Os emuladores usaram somente demo-marcaflow e foram encerrados pelo CLI.

O commit upstream ainda não estava integrado nem lançado; a condição temporária e sua retirada estão em CONTRIBUTING.md. Resultados em Windows/Node 24.15.0: Linux/Node 22 e 24 ainda precisam executar esta revisão na CI. A main e o PR remoto não foram alterados; não houve publicação.
