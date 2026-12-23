#!/usr/bin/env python3
"""Serviço próprio de indexação da RPI, busca prévia e análise automática por IA."""

from __future__ import annotations

import hmac
import json
import os
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from monitorar_rpi import load_portfolio, write_report  # noqa: E402
from rpi_sync import sync_latest_rpi  # noqa: E402
from inpi_core import (  # noqa: E402
    InpiIndexStore,
    analyze_findings_with_ai,
    parse_classes,
)

MAX_JSON_BYTES = 512 * 1024


def read_service_token(environ=None) -> str:
    env = os.environ if environ is None else environ
    token_file = env.get("INPI_SERVICE_TOKEN_FILE")
    if token_file:
        if env.get("INPI_SERVICE_TOKEN"):
            raise RuntimeError("Configure somente uma origem do token INPI.")
        token = Path(token_file).read_text(encoding="utf-8").strip()
        if len(token) < 32:
            raise RuntimeError("Arquivo de token INPI vazio ou inválido; serviço não iniciado.")
        return token
    return env.get("INPI_SERVICE_TOKEN", "").strip()


class RpiWatcher(threading.Thread):
    def __init__(self, store: InpiIndexStore, work_dir: Path, interval_seconds: int = 1800, *,
                 portfolio_path: Optional[Path] = None, reports_dir: Optional[Path] = None):
        super().__init__(daemon=True)
        self.store = store
        self.work_dir = work_dir
        self.interval_seconds = max(300, interval_seconds)
        self.last_error = ""
        self.last_check_at = ""
        self.last_success_at = ""
        self.portfolio_path = portfolio_path
        self.reports_dir = reports_dir
        self.portfolio_status = "not-configured"
        self.sync_lock = threading.Lock()
        self._stop_event = threading.Event()
        if reports_dir:
            try:
                previous = json.loads((reports_dir / "rpi-status.json").read_text(encoding="utf-8"))
                self.last_check_at = previous.get("lastCheckAt", "")
                self.last_success_at = previous.get("lastSuccessAt", "")
                self.last_error = previous.get("lastError", "")
            except (OSError, ValueError):
                pass

    def status(self) -> dict:
        return {"enabled": True, "intervalSeconds": self.interval_seconds, "lastCheckAt": self.last_check_at,
                "lastSuccessAt": self.last_success_at, "lastError": self.last_error, "portfolioStatus": self.portfolio_status}

    def report_edition(self, rpi: str) -> None:
        if not self.portfolio_path or not self.reports_dir:
            return
        portfolio = load_portfolio(self.portfolio_path, allow_empty=True)
        if not portfolio:
            self.portfolio_status = "empty"
            return
        self.portfolio_status = "configured"
        report_path = self.reports_dir / f"monitoramento-RPI-{rpi}.json"
        # Reprocessar também quando o operador atualizar a carteira monitorada.
        if report_path.exists() and report_path.stat().st_mtime >= self.portfolio_path.stat().st_mtime:
            return
        report = self.store.analyze_portfolio(list(portfolio.values()), rpi=rpi)
        report["generatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        report["officialPortal"] = "https://revistas.inpi.gov.br/rpi/"
        write_report(report, self.reports_dir)

    def sync_once(self) -> dict:
        with self.sync_lock:
            self.last_check_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            try:
                result = sync_latest_rpi(self.store, self.work_dir, on_edition=self.report_edition)
                self.last_success_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                self.last_error = ""
                return result
            except Exception as error:
                self.last_error = str(error)
                raise
            finally:
                if self.reports_dir:
                    self.reports_dir.mkdir(parents=True, exist_ok=True)
                    target = self.reports_dir / "rpi-status.json"
                    temporary = target.with_suffix(".tmp")
                    temporary.write_text(json.dumps(self.status(), ensure_ascii=False) + "\n", encoding="utf-8")
                    temporary.replace(target)

    def stop(self) -> None:
        self._stop_event.set()

    def run(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.sync_once()
            except Exception as error:
                self.last_error = str(error)
            self._stop_event.wait(self.interval_seconds)


def create_handler(
    store: InpiIndexStore,
    *,
    service_token: str = "",
    work_dir: Optional[Path] = None,
    watcher: Optional[RpiWatcher] = None,
    ai_config: Optional[dict] = None,
):
    resolved_dir = work_dir or Path(os.environ.get("INPI_DOWNLOAD_DIR", "/data/rpis"))

    class InpiIndexHandler(BaseHTTPRequestHandler):
        server_version = "MarcaFlowInpiIndex/1.0"

        def log_message(self, format: str, *args) -> None:
            return

        def _send_json(self, payload: dict, status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self) -> bool:
            if not service_token:
                return True
            header = self.headers.get("Authorization", "")
            if not header.startswith("Bearer "):
                return False
            token = header[7:].strip()
            return hmac.compare_digest(token.encode("utf-8"), service_token.encode("utf-8"))

        def _read_json(self) -> dict:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError as err:
                raise ValueError("Content-Length inválido.") from err
            if length <= 0 or length > MAX_JSON_BYTES:
                raise ValueError("Payload ausente ou acima do limite permitido.")
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("JSON deve ser um objeto.")
            return data

        def _health(self) -> dict:
            status = store.get_status()
            status["authRequired"] = bool(service_token)
            status["instanceId"] = os.environ.get("INPI_INSTANCE_ID", "")
            if watcher:
                status["scheduler"] = watcher.status()
                if watcher.last_error or not watcher.last_success_at:
                    status["ok"] = False
            return status

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/health":
                self._send_json(self._health(), 200)
                return

            if not self._authorized():
                self._send_json({"error": "Autenticação obrigatória do serviço."}, 401)
                return

            if parsed.path == "/ready":
                status = self._health()
                self._send_json(status, 200 if status["ok"] and status["totalProcesses"] > 0 else 503)
                return

            if parsed.path == "/search":
                qs = urllib.parse.parse_qs(parsed.query)
                query = (qs.get("q") or qs.get("brand") or [""])[0]
                number = (qs.get("number") or [""])[0]
                classes = parse_classes((qs.get("classes") or [""])[0])
                limit_raw = (qs.get("limit") or ["30"])[0]
                try:
                    limit = int(limit_raw)
                except ValueError:
                    limit = 30
                if not query.strip() and not number.strip():
                    self._send_json({"error": "Informe o nome da marca ou número do processo."}, 400)
                    return
                results = store.search(query=query, classes=classes, number=number, limit=limit)
                status = store.get_status()
                self._send_json({
                    "query": query,
                    "classes": classes,
                    "number": number,
                    "lastRpi": status.get("lastRpi", ""),
                    "total": len(results),
                    "results": results,
                })
                return

            if parsed.path.startswith("/process/"):
                number = parsed.path.removeprefix("/process/").strip("/")
                proc = store.get_process(number)
                if not proc:
                    self._send_json({"error": "Processo não encontrado no índice."}, 404)
                    return
                self._send_json(proc)
                return

            self._send_json({"error": "Rota não encontrada."}, 404)

        def do_POST(self) -> None:
            if not self._authorized():
                self._send_json({"error": "Autenticação obrigatória do serviço."}, 401)
                return

            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/rpi/sync":
                try:
                    result = watcher.sync_once() if watcher else sync_latest_rpi(store, resolved_dir)
                    self._send_json(result, 200)
                except Exception as error:
                    self._send_json({"error": f"Falha ao sincronizar RPI: {error}"}, 502)
                return

            if parsed.path == "/portfolio/analyze":
                try:
                    body = self._read_json()
                except ValueError as error:
                    self._send_json({"error": str(error)}, 400)
                    return
                processes = body.get("processes")
                if not isinstance(processes, list) or len(processes) > 5000:
                    self._send_json({"error": "Informe até 5000 processos em 'processes'."}, 400)
                    return
                requested_rpi = body.get("rpi")
                try:
                    findings = store.analyze_portfolio(processes, rpi=requested_rpi)
                except ValueError as error:
                    self._send_json({"error": str(error)}, 404)
                    return
                ai_analysis = analyze_findings_with_ai(findings, config=ai_config)
                self._send_json({**findings, "aiAnalysis": ai_analysis}, 200)
                return

            self._send_json({"error": "Rota não encontrada."}, 404)

    return InpiIndexHandler


def main() -> int:
    host = os.environ.get("BIND_HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8080"))
    db_path = Path(os.environ.get("INPI_DB_PATH", "/data/inpi-index.db"))
    download_dir = Path(os.environ.get("INPI_DOWNLOAD_DIR", "/data/rpis"))
    service_token = read_service_token()
    if host not in ("127.0.0.1", "localhost", "::1") and not service_token and os.environ.get("ALLOW_UNAUTHENTICATED") != "true":
        raise RuntimeError("Defina INPI_SERVICE_TOKEN ao expor o serviço fora de loopback.")

    store = InpiIndexStore(db_path)
    watcher = None
    if os.environ.get("ENABLE_RPI_WATCHER", "true").lower() == "true":
        interval = int(os.environ.get("RPI_WATCH_INTERVAL_SECONDS", "1800"))
        portfolio_path = os.environ.get("INPI_PORTFOLIO_PATH")
        reports_dir = os.environ.get("INPI_REPORTS_DIR")
        watcher = RpiWatcher(store, download_dir, interval_seconds=interval,
                             portfolio_path=Path(portfolio_path) if portfolio_path else None,
                             reports_dir=Path(reports_dir) if reports_dir else None)

    handler = create_handler(store, service_token=service_token, work_dir=download_dir, watcher=watcher)
    server = ThreadingHTTPServer((host, port), handler)
    if watcher:
        watcher.start()
    print(f"MarcaFlow INPI Index em http://{host}:{port} (db={db_path})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if watcher:
            watcher.stop()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
