#!/usr/bin/env python3
"""Instala snapshots privados fora de Documents e inicia os LaunchAgents do MarcaFlow."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
LABELS = ("br.com.marcaflow.monitor-rpi", "br.com.marcaflow.production-monitor", "br.com.marcaflow.inpi-tunnel")
SOURCES = ("baixar_rpi.py", "monitorar_rpi.py", "services/inpi-index/inpi_core.py",
           "services/inpi-index/rpi_sync.py", "services/inpi-index/server.py", "scripts/monitor-production.js")


def prepare_install(project: Path, library: Path, python: str, node: str, local_index: bool = False) -> dict:
    cloud_config = project / 'ops/inpi-cloud.json'
    cloud_mode = cloud_config.exists() and json.loads(cloud_config.read_text()).get('hosting') == 'cloudflare-sqlite' and not local_index
    runtime = library / "Application Support" / "MarcaFlow" / "rpi"
    logs = library / "Logs" / "MarcaFlow"
    agents = library / "LaunchAgents"
    for directory in (runtime, logs, agents, runtime / "data", runtime / "relatorios", runtime / "importacoes"):
        directory.mkdir(parents=True, exist_ok=True)
    for directory in (runtime, logs):
        directory.chmod(0o700)
    digest = hashlib.sha256()
    for name in SOURCES:
        digest.update(name.encode())
        digest.update((project / name).read_bytes())
    release = runtime / "releases" / digest.hexdigest()[:16]
    for name in SOURCES:
        target = release / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes((project / name).read_bytes())
    portfolio = runtime / "carteira-monitorada.json"
    if not portfolio.exists():
        shutil.copyfile(project / "carteira-monitorada.json", portfolio)
        portfolio.chmod(0o600)
    database = runtime / "data" / "inpi-index.db"
    source_database = project / "data" / "inpi-index.db"
    if source_database.exists() and not database.exists():
        # A API inclui WAL de forma consistente; nunca copiar somente o .db aberto.
        temporary = database.with_suffix(".migrating")
        try:
            with sqlite3.connect(source_database.resolve().as_uri() + "?mode=ro", uri=True) as source:
                with sqlite3.connect(temporary) as destination:
                    source.backup(destination)
                    if destination.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                        raise RuntimeError("A cópia do índice não passou na verificação de integridade.")
            temporary.chmod(0o600)
            temporary.replace(database)
        finally:
            temporary.unlink(missing_ok=True)

    common = {"RunAtLoad": True, "WorkingDirectory": str(release)}
    definitions = {
        LABELS[0]: {**common, "KeepAlive": True, "ThrottleInterval": 60,
            "ProgramArguments": [python, "-u", str(release / "services/inpi-index/server.py")],
            "EnvironmentVariables": {"BIND_HOST": "127.0.0.1", "PORT": "8080", "INPI_DB_PATH": str(database),
                "INPI_DOWNLOAD_DIR": str(runtime / "importacoes"), "ENABLE_RPI_WATCHER": "true",
                "INPI_INSTANCE_ID": release.name,
                "RPI_WATCH_INTERVAL_SECONDS": "1800", "INPI_PORTFOLIO_PATH": str(portfolio),
                "INPI_REPORTS_DIR": str(runtime / "relatorios")}},
        LABELS[1]: {**common, "StartInterval": 1800,
            "ProgramArguments": [node, str(release / "scripts/monitor-production.js"), "--output", str(runtime / "relatorios/production-status.json")]}
    }
    token_file = runtime / "secrets" / "inpi-service-token"
    if token_file.exists():
        definitions[LABELS[0]]["EnvironmentVariables"]["INPI_SERVICE_TOKEN_FILE"] = str(token_file)
    tunnel_token_file = runtime / "secrets" / "cloudflare-tunnel-token"
    if tunnel_token_file.exists() and not cloud_mode:
        cloudflared = shutil.which("cloudflared")
        if not cloudflared or not token_file.exists():
            raise RuntimeError("Túnel exige cloudflared instalado e token de autenticação do índice.")
        definitions[LABELS[2]] = {**common, "KeepAlive": True, "ThrottleInterval": 30,
            "ProgramArguments": [cloudflared, "tunnel", "--no-autoupdate", "--loglevel", "warn",
                                 "--metrics", "127.0.0.1:20251", "run", "--token-file", str(tunnel_token_file)]}
    if cloud_mode:
        definitions.pop(LABELS[0])
    paths = []
    for label, definition in definitions.items():
        definition.update(Label=label, StandardOutPath=str(logs / f"{label}.log"), StandardErrorPath=str(logs / f"{label}.error.log"))
        target = agents / f"{label}.plist"
        temporary = target.with_suffix(".tmp")
        temporary.write_bytes(plistlib.dumps(definition))
        temporary.chmod(0o600)
        temporary.replace(target)
        paths.append(str(target))
    metadata = {"runtime": str(runtime), "release": str(release), "sourceRoot": str(project),
                "sourceHash": digest.hexdigest(), "agents": paths, "mode": "cloud-monitor" if cloud_mode else "local-index"}
    (runtime / "installed.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    return metadata


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare-only", action="store_true", help="Gera arquivos sem carregar serviços; permite validação isolada.")
    parser.add_argument("--library-root", type=Path, default=Path.home() / "Library")
    parser.add_argument("--local-index", action="store_true", help="Inicia explicitamente a instalação legada do índice neste Mac.")
    args = parser.parse_args()
    if not args.prepare_only and (sys.platform != "darwin" or args.library_root != Path.home() / "Library"):
        raise RuntimeError("A instalação ativa exige o Library do usuário atual no macOS.")
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js 22.22.2+ não encontrado no PATH.")
    metadata = prepare_install(ROOT, args.library_root, shutil.which("python3") or sys.executable, node, args.local_index)
    # Só a instalação explícita substitui o serviço; os testes nunca chamam launchctl.
    domain = f"gui/{os.getuid()}"
    if not args.prepare_only:
        for label in LABELS:
            target = f"{domain}/{label}"
            if subprocess.run(["launchctl", "print", target], capture_output=True).returncode == 0:
                subprocess.run(["launchctl", "bootout", target], capture_output=True, check=False)
                for _ in range(40):
                    if subprocess.run(["launchctl", "print", target], capture_output=True).returncode != 0:
                        break
                    time.sleep(0.25)
                else:
                    raise RuntimeError(f"Não foi possível parar {label}; a nova instância não será iniciada.")
    if args.prepare_only:
        print(json.dumps(metadata, indent=2))
        return 0
    for label in (LABELS[0], LABELS[2]):
        action = "disable" if metadata["mode"] == "cloud-monitor" else "enable"
        subprocess.run(["launchctl", action, f"{domain}/{label}"], capture_output=True, check=True)
    for path in metadata["agents"]:
        # O launchd pode concluir o bootout de forma assíncrona (erro EIO).
        for attempt in range(5):
            result = subprocess.run(["launchctl", "bootstrap", domain, path], capture_output=True)
            if result.returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError(f"Falha ao carregar {Path(path).name}: {result.stderr.decode(errors='replace').strip()}")
    if metadata["mode"] == "cloud-monitor":
        print(json.dumps({"installed": True, **metadata, "index": "Cloudflare SQLite; independente do Mac"}, indent=2))
        return 0
    for _ in range(90):
        try:
            with urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=2) as response:
                status = json.load(response)
            if status.get("scheduler", {}).get("enabled") and status.get("instanceId") == Path(metadata["release"]).name:
                if len(metadata["agents"]) == 3:
                    if not status.get("authRequired"):
                        raise RuntimeError("Túnel configurado sem autenticação do índice; instalação interrompida.")
                    with urllib.request.urlopen("http://127.0.0.1:20251/ready", timeout=2) as ready:
                        if ready.status != 200:
                            continue
                print(json.dumps({"installed": True, **metadata, "health": "http://127.0.0.1:8080/health",
                                  "sync": "Acompanhe scheduler.lastSuccessAt/lastError até a primeira sincronização terminar."}, indent=2))
                return 0
        except (OSError, ValueError):
            pass
        time.sleep(1)
    raise RuntimeError("Serviços carregados, mas API local ou túnel não ficaram prontos em 90 segundos; confira Library/Logs/MarcaFlow.")


if __name__ == "__main__":
    raise SystemExit(main())
