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

## Integração com o MarcaFlow (Cloudflare Pages)

Configure nas variáveis de ambiente / secrets do projeto `marcaflow` no Cloudflare Pages:

- `INPI_INDEX_URL`: URL HTTPS do serviço acima (ex.: Cloud Run ou VPS com TLS)
- `INPI_SERVICE_TOKEN`: mesmo segredo configurado no container para autenticar as chamadas vindas dos endpoints `/api/inpi-search` e `/api/inpi-monitor`
