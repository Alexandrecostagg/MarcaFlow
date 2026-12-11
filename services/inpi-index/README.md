# Serviço Próprio INPI Index + Vigília RPI + Análise IA

Backend independente (Python 3 + SQLite FTS5, sem dependências pagas de terceiros) para:

1. **Vigiar e baixar a RPI** automaticamente assim que uma nova edição `RMxxxx.zip` é publicada em `https://revistas.inpi.gov.br/rpi/`.
2. **Indexar processos, marcas, classes de Nice, titulares, despachos e `<texto-complementar>`** em SQLite FTS5 com normalização e chave fonética em português.
3. **Executar busca prévia** (`/search`) e histórico por número (`/process/<numero>`).
4. **Cruzar carteira e detectar colidências na última RPI** (`/portfolio/analyze`), acionando a IA configurada (`DEEPSEEK_API_KEY` ou `AI_API_BASE` compatível com OpenAI/Ollama, com fallback determinístico offline) somente sobre os achados.

## Execução local ou Docker

```sh
# Local com Python 3.9+ (loopback dispensa INPI_SERVICE_TOKEN obrigatório)
BIND_HOST=127.0.0.1 PORT=8080 INPI_DB_PATH=./data/inpi-index.db INPI_DOWNLOAD_DIR=./importacoes python3 services/inpi-index/server.py

# Ou via Docker Compose (da pasta services/inpi-index/)
INPI_SERVICE_TOKEN=troque-por-um-segredo-forte docker compose up -d --build
```

## Carga inicial (RPIs ou Dados Abertos)

```sh
python3 - <<'PY'
from pathlib import Path
import sys
sys.path.insert(0, "services/inpi-index")
from inpi_core import InpiIndexStore

store = InpiIndexStore("./data/inpi-index.db")
print(store.ingest_rpi_xml(Path("importacoes/RM2891.xml")))
PY
```

Para carga histórica CSV do Portal de Dados Abertos do INPI, utilize `store.ingest_open_data_csv(Path("dados-abertos.csv"))`.

## Integração com o MarcaFlow (Cloudflare Pages)

Configure nas variáveis de ambiente / secrets do projeto `marcaflow` no Cloudflare Pages:

- `INPI_INDEX_URL`: URL HTTPS do serviço acima (ex.: Cloud Run ou VPS com TLS)
- `INPI_SERVICE_TOKEN`: mesmo segredo configurado no container para autenticar as chamadas vindas dos endpoints `/api/inpi-search` e `/api/inpi-monitor`
