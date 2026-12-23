"""Atualização sequencial: uma interrupção não pode pular edições da RPI."""
from pathlib import Path
from typing import Callable, Optional

from baixar_rpi import PORTAL, cleanup_old_editions, download_edition, extract_edition_number, fetch, find_latest_zip
from inpi_core import InpiIndexStore


def sync_latest_rpi(store: InpiIndexStore, work_dir: Path, on_edition: Optional[Callable] = None) -> dict:
    latest_url = find_latest_zip(fetch(PORTAL).decode("utf-8", errors="replace"))
    latest = int(extract_edition_number(latest_url))
    status = store.get_status()
    previous = int(status.get("lastRpi") or latest)
    if latest < previous:
        raise ValueError("O portal retornou edição anterior à última indexada; índice preservado.")
    if latest - previous > 52:
        raise ValueError("Mais de 52 edições pendentes; execute uma carga histórica explícita antes de retomar.")
    pending = list(range(previous + 1, latest + 1)) if status.get("lastRpi") else [latest]
    # Um relatório interrompido deve ser recuperado antes de avançar o índice.
    if on_edition and status.get("lastRpi"):
        on_edition(status["lastRpi"])
    imported = []
    for edition in pending:
        url = latest_url if edition == latest else f"https://revistas.inpi.gov.br/txt/RM{edition}.zip"
        download = download_edition(url, work_dir)
        imported.append(store.ingest_rpi_xml(download["xmlPath"]))
        if on_edition:
            on_edition(str(edition))
    cleanup_old_editions(work_dir)
    return {"updated": bool(imported), "rpi": str(latest), "imported": imported, **store.get_status()}
