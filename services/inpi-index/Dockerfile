FROM python:3.12-slim

WORKDIR /app

COPY baixar_rpi.py ./
COPY monitorar_rpi.py ./
COPY services/inpi-index/inpi_core.py ./services/inpi-index/inpi_core.py
COPY services/inpi-index/rpi_sync.py ./services/inpi-index/rpi_sync.py
COPY services/inpi-index/server.py ./services/inpi-index/server.py

ENV BIND_HOST=0.0.0.0 \
    PORT=8080 \
    INPI_DB_PATH=/data/inpi-index.db \
    INPI_DOWNLOAD_DIR=/data/rpis \
    ENABLE_RPI_WATCHER=true \
    RPI_WATCH_INTERVAL_SECONDS=1800

VOLUME ["/data"]
EXPOSE 8080

CMD ["python3", "services/inpi-index/server.py"]
