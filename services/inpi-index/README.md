# Índice INPI em nuvem

O site usa a conta Cloudflare existente, sem depender de computador ligado:

```mermaid
flowchart LR
  U[Usuário com login Firebase] --> P[Pages /api/inpi-search]
  P -->|binding INPI_INDEX| W[Worker privado marcaflow-inpi-cloud]
  W --> D[Durable Object: SQLite persistente]
  C[Alarme persistente a cada 30 minutos] --> D
  D -->|Download HTTPS| R[Portal oficial RPI]
```

`ops/inpi-cloud.json` identifica o serviço. `workers_dev=false`, previews desabilitados e ausência de rotas mantêm a origem privada. Pages valida o JWT Firebase; Pages e Worker exigem o mesmo secret `INPI_SERVICE_TOKEN`. Nenhum segredo fica no frontend ou Git. O monitor autenticado informa `hosting=cloudflare-sqlite`, `macRequired=false` e o agendador. `/api/inpi-health` expõe somente disponibilidade, edição e cobertura.

## Armazenamento e cobertura

Os registros e despachos históricos são armazenados em blocos pequenos com prefixos numéricos que não se sobrepõem. A divisão é adaptativa; nenhum processo é eliminado para caber na franquia. FTS5 seleciona blocos, e os registros são filtrados e classificados individualmente por número, texto, fonética e classes. A análise percorre os candidatos da edição, preservando também colidências aproximadas sem prefixo em comum.

SQLite persiste fora da memória e sobrevive a reinícios e novas publicações. A carga inicial preserva as edições 2890, 2891, 2918, 2919 e 2920 e seus 164.216 processos. A carga histórica preenche lacunas explicitamente configuradas, inicialmente 2892–2917, completando a janela 2890–2920. O monitor autenticado informa `coverageRange` e o progresso `history`, com edições pendentes. A cobertura continua `imported-editions-only`: não é todo o acervo INPI nem garantia de disponibilidade de marca.

Os blocos novos usam compressão nativa `node:zlib`, sem perda, no formato compatível `MFZ1` e os leitores também aceitam JSON legado. Blocos existentes são convertidos somente quando alterados, sem duplicar o catálogo. O índice de busca só é regravado quando seus termos mudam. Importar uma edição antiga acrescenta despachos e processos ausentes, preservando marca, titular, classe e último despacho já conhecidos de uma edição mais recente. A última RPI global nunca retrocede.

## Atualização automática

O alarme persistente do próprio Durable Object consulta o portal oficial a cada 30 minutos. Não usa os cinco slots de Cron Triggers da conta; nenhum agendamento de outro projeto é alterado. O alarme é rearmado após sucesso ou falha e a readiness recupera um alarme ausente. Importa no máximo uma edição pendente por execução, sem saltar a sequência. Lacunas acima de 52 edições exigem intervenção explícita. ZIP é lido em streaming com limite de 64 MiB; o XML tem limite de 256 MiB, rejeita DTD e valida edição, data, estrutura e encerramento antes de gravar. Cada edição inteira e seu marcador são confirmados na mesma transação. Falha preserva a última edição completa e fica em `scheduler.lastError`.

Não há polling contínuo, servidor contratado ou IA paga. O serviço hiberna quando ocioso. A análise retorna resumo determinístico; prazos e colidências devem ser conferidos nas fontes oficiais. A operação depende das franquias Cloudflare e do portal INPI, sem depender do Mac ou de sessões CLI para tarefas já instaladas.

O probe público e o monitor autenticado acusam falha do atualizador ou ausência de sincronização bem-sucedida nas últimas duas horas. A presença de uma edição em preparação, inclusive em pausa diária de orçamento, mantém as consultas periódicas ao portal com o mesmo intervalo e registra RPIs novas em `scheduler.pendingEditions`. Outra edição só pode ser aplicada após a confirmação do lote atual. A espera planejada não impede a atualização do monitor; uma falha real do portal continua visível. O catálogo preenchido não encobre um alarme interrompido. A consulta à última edição completa permanece disponível enquanto o problema é corrigido.

## Custos e limites

A troca de plano da conta não libera automaticamente os limites internos. Não habilitar serviços adicionais. Os limites do MarcaFlow valem para um catálogo e reiniciam às 00h UTC (21h em Brasília). As [travas de faturamento](https://developers.cloudflare.com/billing/manage/spend-management/) são separadas para Workers e Durable Objects e afetam toda a conta. Elas podem interromper outros projetos e não cobrem armazenamento, IA ou outros produtos. Consulte a utilização faturável diretamente na Cloudflare.

A cada dia o catálogo admite até 1.000 pesquisas textuais, 100 análises de carteira e 100 comparações interativas. Cada tentativa reserva uma unidade antes do cálculo. Falhas não devolvem a unidade. Quando restam até 1.000 gravações, essas operações também param com HTTP 429 para priorizar a rotina da RPI. Consultas diretas por número e leitura de alertas permanecem disponíveis. A rota privada `/health` informa os limites e o consumo em `costLimits` e `writeBudget.operations`. O monitor de produção emite um aviso no GitHub Actions ao detectar 80% do limite diário de uma categoria, das gravações gerais ou da margem de armazenamento para admissão. Usa a consulta de saúde existente e expõe somente um sinal agregado. Não estima a fatura.

O contador `writeBudget.nativeRowsKnown` registra gravações confirmadas reportadas pelo SQLite; `rows` inclui também reservas cujo consumo ficou incerto após interrupção ou rollback. A carga histórica reserva pelo menos 10 mil linhas, com estimativa adaptativa de 1,5 vez o custo da edição anterior, e só inicia se couber no teto de 45 mil/dia. Essa mesma reserva define o limite da transação: não há um segundo teto fixo de 10 mil que cancele edições já admitidas. Se o SQLite reportar custo maior que a reserva, a transação é cancelada, o consumo incerto continua contabilizado pelo maior valor observado e a próxima tentativa exige uma previsão maior, dentro do mesmo teto diário. Restam margens para atualizações novas e outros projetos. O limite geral do catálogo é 60 mil/dia, e novas edições exigem margem para a preparação e a confirmação. A estimativa final acrescenta também o custo de remover os lotes temporários. Estes contadores não medem outros projetos; observar métricas globais antes de ativar cargas grandes.

No Free, o teto por objeto é 1 GB e o total da conta é 5 GB. A carga histórica pausa antes de começar se o banco já ocupa 750 MB; se a transação atingir 900 MB, é cancelada integralmente. Ao esgotar o orçamento diário, a rotina retoma após 00:01 UTC, sem forçar reset de contador ou upgrade. Entre edições, os alarmes ocorrem a cada minuto; durante a preparação em lotes, a cada segundo; em pausa ou sem pendências, a cada 30 minutos. As escritas de controle também são contabilizadas. O Worker configura 30.000 ms de CPU e 50 subrequisições por execução. São limites individuais, sem garantia de teto financeiro.

Referências: [preços e franquias](https://developers.cloudflare.com/durable-objects/platform/pricing/), [limites](https://developers.cloudflare.com/durable-objects/platform/limits/), [SQLite e FTS5](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/). A produção não usa mais a beta de Workers VPC.

## Carga histórica autônoma

Depois de publicar o Worker validado, iniciar o proxy privado temporário `node scripts/inpi-cloud-proxy.mjs` e executar:

```sh
node scripts/inpi-history.mjs --action start --from 2890 --to 2920 --execute
node scripts/inpi-history.mjs --action status
# Controle opcional do operador:
node scripts/inpi-history.mjs --action pause --execute
node scripts/inpi-history.mjs --action resume --execute
```

Encerrar o proxy após configurar: o Mac, a CLI e o proxy não executam downloads nem retomadas. O mesmo alarme persistente prioriza novas RPIs; se nenhuma foi importada naquela invocação, processa no máximo uma lacuna, da mais recente para a mais antiga. Edições acima de 500 registros usam `edition_stage`: o download validado é dividido por prefixos, e cada alarme prepara até 16 blocos com cursor persistido. A busca continua lendo somente a edição completa anterior. A confirmação final reutiliza blocos comprimidos e termos de busca já preparados, na mesma transação que o marcador da edição e a limpeza da preparação. Cada fase reserva e contabiliza suas gravações; uma pausa diária mantém os lotes e não exige novo download. Interrupções preservam a reserva incerta e reduzem o lote seguinte. Um plano confirma edição e registros atomicamente; repetição não duplica registros ou despachos. Falha de conexão ou HTTP 5xx tem uma segunda tentativa após um segundo, antes de qualquer gravação da edição. HTTP 429, arquivo ausente, XML inválido ou falha persistente mantém a lacuna e aplica espera crescente por alarme, sem saltá-la. Pausas históricas não tornam a sincronização corrente artificialmente desatualizada. `paused-storage` requer avaliação do operador; não contrata espaço.

Antes de iniciar, o serviço obtém um bookmark PITR real do estado anterior; o operador guarda esse identificador em `relatorios/inpi-history-recovery.json` (ignorado pelo Git, modo 0600). O bookmark tem a janela de 30 dias do provedor e não substitui um backup externo. O ensaio de restauração usa somente um objeto descartável. As rotas `/history/*` são privadas e não são encaminhadas pelas Functions do site. O monitor autenticado apresenta progresso sem expor o bookmark.

Para conter um problema, pausar o plano e manter o leitor compatível. Depois da primeira escrita comprimida, **não publicar código antigo que só lê JSON**: reverter comportamento preservando `packs.js` e os leitores `decodePack`. Restaurar PITR substitui o estado completo e exige autorização própria; nunca executar restauração em produção para testar.

## Primeira migração, explícita e retomável

1. Executar a CI e publicar `workers/inpi-cloud/wrangler.toml` na conta existente. Configurar o secret com a credencial já usada em Pages, via stdin seguro; não inserir valores em argumentos ou logs.
2. Exportar snapshot consistente, somente com dados públicos INPI:

```sh
python3 scripts/export-inpi-cloud.py --db "$HOME/Library/Application Support/MarcaFlow/rpi/data/inpi-index.db" --out data/inpi-cloud-seed
```

3. Iniciar `node scripts/inpi-cloud-proxy.mjs`: proxy temporário em loopback, remote preview e binding privado, sem URL pública de administração. Em outro terminal: `node scripts/bootstrap-inpi-cloud.mjs --execute --seed data/inpi-cloud-seed`.
4. O bootstrap verifica SHA-256 por parte, recusa sobreposição, ordem incorreta ou totais divergentes, e retoma da última parte confirmada. A origem fica indisponível durante a preparação. Ao concluir, o bootstrap fecha e não pode sobrescrever a base ativa.
5. Conferir readiness, consumo e sincronização pelo proxy antes de publicar Pages com o binding novo. Encerrar o proxy. Não repetir bootstrap sobre produção como tentativa de conserto; investigar e usar migração compatível.
6. Executar `node scripts/smoke-inpi-live.mjs --execute`: conta Firebase temporária, busca de processo conhecido, anonimato recusado, hospedagem em nuvem e análise. Não exige API local ou credencial de serviço; remove a conta ao finalizar. Relatório sanitizado em `relatorios/inpi-integracao-publica-smoke.json`.
7. Desativar API/vigília e túnel do Mac e repetir os probes e o teste autenticado. Esse é o critério de independência local.

As partes em `data/` são ignoradas pelo Git. Não contêm carteira, clientes ou credenciais. O banco original é preservado; o snapshot temporário é removido ao terminar. A publicação normal atualiza código e preserva o SQLite em nuvem.

O diagnóstico autenticado preserva `lastFailure` com edição, horário, reserva, limite e linhas reportadas. A pausa de orçamento não apaga o erro anterior; sucesso limpa o erro ativo e conserva a última falha para auditoria. Atualizações de código não devolvem reservas antigas cujo consumo seja incerto.

## Acompanhamento e aviso de conclusão

`/api/inpi-history` expõe somente contagens agregadas, intervalo, estado e datas validadas. Não retorna processos, clientes, lacunas individuais, segredos, erros internos ou bookmark PITR. Falta de sincronização ou inconsistência gera HTTP 503 e nunca declara conclusão.

O workflow existente `monitor-production.yml` consulta esse resumo a cada 30 minutos em runner Ubuntu padrão, no repositório público. O job tem somente leitura de código e escrita de issues; não recebe credencial Cloudflare, Firebase ou do Mac. O registro configurado em `ops/inpi-history-watch.json` é atualizado com um snapshot verificável. Ao confirmar as 31 RPIs da janela 2890–2920 e zero lacunas, publica um único comentário mencionando o proprietário e fecha a issue. Falha entre comentário e fechamento não duplica o aviso; após fechar, deixa de consultar o catálogo. Não cria artifacts, cache, serviço pago ou Cron Trigger.

Um acompanhamento pessoal em nuvem pode ler essa issue pelo conector GitHub e avisar no ChatGPT, sem arquivos locais ou segredos. Deve exigir o snapshot completo e o fechamento por conclusão, ignorar pausas normais da franquia e se desativar após avisar. A conexão GitHub foi validada antes da configuração; o ID e o resultado da criação do acompanhamento ficam no relatório operacional local, não no código.

## Mac, desenvolvimento e retorno

`zsh instalar_agendamento_macos.sh` instala somente o monitor público complementar no modo nuvem. Descarrega e desabilita `br.com.marcaflow.monitor-rpi` e `br.com.marcaflow.inpi-tunnel`, preservando banco, carteira, segredos e logs. O monitor salva `~/Library/Application Support/MarcaFlow/rpi/relatorios/production-status.json`. Complementa o monitor do GitHub; não é dependência do site.

Para iniciar a instalação legada explicitamente: `zsh instalar_agendamento_macos.sh --local-index`. Mantém API em `127.0.0.1:8080`, vigília e, se credenciado, túnel. O Worker `inpi-bridge` e `ops/inpi-private.json` são referência de retorno; Pages atualmente aponta à nuvem. Não alternar o site antes de validar a origem escolhida.

Para retornar só código, publicar a versão anterior do Worker e conferir compatibilidade do SQLite. Retornar o índice ao Mac exige habilitar a origem legada, conferir edição e então publicar Pages com o binding anterior. Não apagar catálogo em nuvem, índice local ou backups como parte do retorno. A migração não modifica o backup manual do Firestore nem ativa R2 ou rotinas comerciais novas.
