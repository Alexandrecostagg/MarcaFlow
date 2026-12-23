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

A instalação gera os plists para o usuário atual, copia apenas o código necessário para um snapshot em `~/Library/Application Support/MarcaFlow/rpi/releases/` e inicia dois LaunchAgents:

- `br.com.marcaflow.monitor-rpi`: API em loopback com reinício automático, consulta do portal a cada 1800 segundos, indexação e relatório da carteira monitorada.
- `br.com.marcaflow.production-monitor`: quatro probes HTTP do site, a cada 1800 segundos, com resultado em `relatorios/production-status.json`.

O processo não precisa ler scripts, dados ou logs em `Documents`. Na primeira instalação, o banco existente em `data/inpi-index.db` é copiado com `sqlite3.backup()` e passa por `integrity_check`. A cópia de origem permanece preservada. O banco operacional passa a ser `~/Library/Application Support/MarcaFlow/rpi/data/inpi-index.db`; a carteira monitorada fica no mesmo runtime em `carteira-monitorada.json`. Reinstalar atualiza o código, preservando banco e carteira operacionais. Para mudar a carteira da automação, edite essa cópia explicitamente.

Depois da primeira carga, a vigília importa em ordem as edições entre a última conhecida e a mais recente do portal. Erros de download, XML, índice ou relatório ficam registrados e a próxima tentativa retoma sem pular edições. Lacunas acima de 52 edições exigem carga histórica explícita. Downloads usam arquivos temporários e validam XML e edição antes de substituir arquivos existentes.

Confira `scheduler.lastSuccessAt`, `lastCheckAt` e `lastError` em `/health` e em `relatorios/rpi-status.json`. `portfolioStatus: empty` informa que ainda não há processos numerados na carteira; isso não bloqueia a atualização global do índice. A API pode responder enquanto a primeira sincronização ainda está em andamento: `ok: false` nessa fase não equivale a serviço parado. Logs ficam em `~/Library/Logs/MarcaFlow`. Reinstale após atualizar o checkout. `zsh remover_agendamento_macos.sh` remove os dois LaunchAgents e preserva os dados e logs. `rodar_monitoramento.sh` continua sendo uma execução manual no checkout, sem notificação por padrão; `--notify` é explícito.

Os serviços rodam somente durante a sessão do usuário. Suspensão, logout e falta de rede impedem execução; o monitor local complementa os atrasos do Actions, sem prometer disponibilidade contínua. A instalação não cria hospedagem HTTPS ou expõe o Mac à internet.

## Integração com o MarcaFlow (Cloudflare Pages)

Configure nas variáveis de ambiente / secrets do projeto `marcaflow` no Cloudflare Pages:

- `INPI_INDEX_URL`: URL HTTPS do serviço acima (ex.: Cloud Run ou VPS com TLS)
- `INPI_SERVICE_TOKEN`: mesmo segredo configurado no container para autenticar as chamadas vindas dos endpoints `/api/inpi-search` e `/api/inpi-monitor`
