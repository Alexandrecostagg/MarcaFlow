# Serviço Próprio INPI Index + Vigília RPI + Análise IA

Backend independente (Python 3 + SQLite FTS5, sem dependências pagas de terceiros) para:

1. **Vigiar e baixar a RPI** automaticamente assim que uma nova edição `RMxxxx.zip` é publicada em `https://revistas.inpi.gov.br/rpi/`.
2. **Indexar processos, marcas, classes de Nice, titulares, despachos e `<texto-complementar>`** em SQLite FTS5 com normalização e chave fonética em português.
3. **Executar busca prévia** (`/search`) e histórico por número (`/process/<numero>`).
4. **Cruzar carteira e detectar colidências na última RPI** (`/portfolio/analyze`), acionando a IA configurada (`DEEPSEEK_API_KEY` ou `AI_API_BASE` compatível com OpenAI/Ollama, com fallback determinístico offline) somente sobre os achados.

## Execução local ou Docker

```sh
# 1) Indexar XMLs locais da pasta importacoes/ em data/inpi-index.db
npm run inpi:ingest

# 2) Subir o serviço local com vigília automática da RPI
npm run inpi:service

# Ou via Docker Compose (da pasta services/inpi-index/)
INPI_SERVICE_TOKEN=troque-por-um-segredo-forte docker compose up -d --build
```

## Carga inicial manual (RPIs específicas ou Dados Abertos)

```sh
python3 services/inpi-index/ingest.py --xml importacoes/RM2890.xml importacoes/RM2891.xml --csv dados-abertos.csv
```

O índice cobre somente as edições/CSVs efetivamente importados. Atualizar a última RPI não cria uma base histórica completa de marcas. O `/health` informa a última edição, o número real de edições e `coverage: imported-editions-only`.

## Automação persistente no macOS

```sh
zsh instalar_agendamento_macos.sh
curl --fail http://127.0.0.1:8080/health
```

A instalação gera os plists para o usuário atual, copia apenas o código necessário para um snapshot em `~/Library/Application Support/MarcaFlow/rpi/releases/` e inicia os LaunchAgents:

- `br.com.marcaflow.monitor-rpi`: API em loopback com reinício automático, consulta do portal a cada 1800 segundos, indexação e relatório da carteira monitorada.
- `br.com.marcaflow.production-monitor`: cinco probes HTTP do site, incluindo readiness do índice, a cada 1800 segundos, com resultado em `relatorios/production-status.json`.
- `br.com.marcaflow.inpi-tunnel`: conector Cloudflare privado com reinício automático, instalado quando o token do túnel está presente no diretório privado.

O processo não precisa ler scripts, dados ou logs em `Documents`. Na primeira instalação, o banco existente em `data/inpi-index.db` é copiado com `sqlite3.backup()` e passa por `integrity_check`. A cópia de origem permanece preservada. O banco operacional passa a ser `~/Library/Application Support/MarcaFlow/rpi/data/inpi-index.db`; a carteira monitorada fica no mesmo runtime em `carteira-monitorada.json`. Reinstalar atualiza o código, preservando banco e carteira operacionais. Para mudar a carteira da automação, edite essa cópia explicitamente.

Depois da primeira carga, a vigília importa em ordem as edições entre a última conhecida e a mais recente do portal. Erros de download, XML, índice ou relatório ficam registrados e a próxima tentativa retoma sem pular edições. Lacunas acima de 52 edições exigem carga histórica explícita. Downloads usam arquivos temporários e validam XML e edição antes de substituir arquivos existentes.

Confira `scheduler.lastSuccessAt`, `lastCheckAt` e `lastError` em `/health` e em `relatorios/rpi-status.json`. `portfolioStatus: empty` informa que ainda não há processos numerados na carteira; isso não bloqueia a atualização global do índice. A API pode responder enquanto a primeira sincronização ainda está em andamento: `ok: false` nessa fase não equivale a serviço parado. Logs ficam em `~/Library/Logs/MarcaFlow`. Reinstale após atualizar o checkout. `zsh remover_agendamento_macos.sh` remove os dois LaunchAgents e preserva os dados e logs. `rodar_monitoramento.sh` continua sendo uma execução manual no checkout, sem notificação por padrão; `--notify` é explícito.

Os serviços rodam somente durante a sessão do usuário. Suspensão, logout e falta de rede impedem execução; o monitor local complementa os atrasos do Actions, sem prometer disponibilidade contínua. A conexão não abre portas de entrada nem cria URL pública para a origem.

## Integração com o MarcaFlow (Cloudflare Pages)

O ambiente configurado utiliza a infraestrutura Cloudflare existente e o índice do Mac:

```mermaid
flowchart LR
  U[Usuário autenticado] --> P[Cloudflare Pages /api/inpi-search]
  P -->|binding INPI_INDEX| W[Worker privado]
  W -->|VPC Service + Tunnel| M[Mac: SQLite FTS5 em 127.0.0.1:8080]
```

- Pages exige Firebase JWT antes de consultar o índice. `INPI_INDEX` é um Service binding para `marcaflow-inpi-bridge`; não requer `INPI_INDEX_URL` nesse modo.
- O Worker tem `workers_dev=false`, previews desabilitados, nenhuma rota pública e somente um VPC Service, fixado em `127.0.0.1:8080`. O túnel não publica aplicações ou redes inteiras.
- `INPI_SERVICE_TOKEN` é um secret criptografado de Pages. A mesma credencial é lida pela origem em `INPI_SERVICE_TOKEN_FILE`; o instalador usa apenas o caminho, nunca o valor, no plist. Token do serviço e do conector ficam em `~/Library/Application Support/MarcaFlow/rpi/secrets/`, com permissão 0600, fora do Git. Não copiar credenciais para logs ou comandos.
- `/ready` da origem exige essa credencial. O probe público `/api/inpi-health` retorna apenas disponibilidade, edição e escopo de cobertura. Credencial incorreta, túnel parado ou índice não pronto retornam indisponibilidade.
- A consulta externa HTTPS legada continua suportada por `INPI_INDEX_URL`, sempre acompanhada de `INPI_SERVICE_TOKEN`.

Identificadores não secretos estão em [ops/inpi-private.json](../../ops/inpi-private.json). O Worker usa o Service ID versionado em `workers/inpi-bridge/wrangler.toml`. O deploy controlado publica primeiro o Worker privado, depois Pages, e verifica a conexão completa. A CI valida o bundle com `wrangler deploy --dry-run`.

### Custos e limites

Não foi contratado servidor, banco, armazenamento ou plano adicional. O índice e a vigília continuam no Mac. Os [primeiros 1.000 túneis são incluídos sem custo](https://developers.cloudflare.com/tunnel/features/tunnels-for-platforms/), [Service bindings não acrescentam cobrança](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) e [Workers VPC está gratuito durante a beta atual](https://developers.cloudflare.com/workers-vpc/). As chamadas de Pages continuam sujeitas à franquia do plano existente. Nenhum recurso de IA pago foi habilitado para a origem; sem provedor configurado, a análise usa o fallback determinístico.

Essa condição do VPC é a vigente em 23/12/2026 e deve ser revista quando a beta terminar; não representa uma promessa de gratuidade futura do fornecedor. A disponibilidade da busca depende do Mac ligado, com sessão iniciada e internet. O restante do site e os dados Firestore permanecem na infraestrutura de nuvem existente.

### Verificação e retorno

Execute `node scripts/smoke-inpi-live.mjs --execute` para testar anonimato recusado, segredo incorreto recusado, busca por um registro público conhecido, monitoramento autenticado e análise sem processos. O ensaio cria uma identidade sintética Firebase e a exclui ao finalizar; não grava carteiras ou clientes. O relatório sanitizado fica em `relatorios/inpi-integracao-publica-smoke.json`.

Para interromper a conexão privada, descarregue somente `br.com.marcaflow.inpi-tunnel` com `launchctl bootout gui/$(id -u)/br.com.marcaflow.inpi-tunnel`. Os endpoints informam indisponibilidade; banco e demais serviços ficam preservados. Para retorno de publicação, selecione o deployment Pages anterior e avalie as regras separadamente. Não excluir o índice nem as cópias como parte do retorno. Para revogar uma credencial comprometida, rotacione os tokens do túnel e do serviço no Cloudflare e no diretório privado, reinstale o LaunchAgent e publique o secret correspondente em Pages antes de validar novamente.
