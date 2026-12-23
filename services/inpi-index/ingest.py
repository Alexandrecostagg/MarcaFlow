#!/usr/bin/env python3
"""Ingestão local em lote de arquivos XML da RPI (ou CSV de Dados Abertos) para o índice SQLite FTS5."""

from __future__ import annotations

import argparse
import glob
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from inpi_core import InpiIndexStore  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Indexa XMLs da RPI e CSVs de Dados Abertos no SQLite FTS5.")
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "inpi-index.db")
    parser.add_argument("--xml", nargs="*", default=[], help="Caminhos ou globs de XMLs RM*.xml")
    parser.add_argument("--csv", nargs="*", default=[], help="Caminhos de CSVs de Dados Abertos")
    args = parser.parse_args()

    store = InpiIndexStore(args.db)
    xml_files: list[Path] = []
    if args.xml:
        for pattern in args.xml:
            matches = sorted(Path(p) for p in glob.glob(pattern))
            xml_files.extend(matches or [Path(pattern)])
    else:
        xml_files = sorted((ROOT / "importacoes").glob("RM*.xml"))

    results = []
    for xml_path in xml_files:
        if not xml_path.exists():
            raise FileNotFoundError(f"XML não encontrado: {xml_path}")
        results.append(store.ingest_rpi_xml(xml_path))

    csv_count = 0
    for csv_path_str in args.csv:
        csv_path = Path(csv_path_str)
        if not csv_path.exists():
            raise FileNotFoundError(f"CSV não encontrado: {csv_path}")
        csv_count += store.ingest_open_data_csv(csv_path)

    status = store.get_status()
    print(json.dumps({"ingestedXmls": results, "ingestedCsvRows": csv_count, "status": status}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
