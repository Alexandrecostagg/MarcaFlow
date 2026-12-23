#!/usr/bin/env python3
"""Cruza a RPI de marcas com uma carteira local, detecta colidências e gera análise operacional com IA."""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional

from baixar_rpi import OUT, download_latest_rpi

_CORE_PATH = Path(__file__).resolve().parent / "services" / "inpi-index" / "inpi_core.py"
_SPEC = importlib.util.spec_from_file_location("inpi_core", _CORE_PATH)
assert _SPEC and _SPEC.loader
_CORE = importlib.util.module_from_spec(_SPEC)
sys.modules["inpi_core"] = _CORE
_SPEC.loader.exec_module(_CORE)
InpiIndexStore = _CORE.InpiIndexStore
analyze_findings_with_ai = _CORE.analyze_findings_with_ai
classify_collision_risk = _CORE.classify_collision_risk
digits = _CORE.digits
dispatch_rule = _CORE.dispatch_rule
iter_rpi_processes = _CORE.iter_rpi_processes
parse_classes = _CORE.parse_classes
parse_date = _CORE.parse_date
sha256_file = _CORE.sha256_file

ROOT = Path(__file__).resolve().parent
DEFAULT_PORTFOLIO = ROOT / "carteira-monitorada.json"
REPORTS = ROOT / "relatorios"


def load_portfolio(path: Path, allow_empty: bool = False) -> dict[str, dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    processes = payload.get("processes", [])
    portfolio = {}
    for process in processes:
        number = digits(process.get("number"))
        if number:
            portfolio[number] = process
    if not portfolio and not allow_empty:
        raise RuntimeError("A carteira nao possui processos numerados para acompanhar.")
    return portfolio


def parse_rpi(xml_path: Path, portfolio: dict[str, dict], detect_collisions: bool = True) -> dict:
    rpi_number = ""
    publication_date = None
    total_processes = 0
    matched_processes = set()
    movements = []
    collisions = []
    brand_targets = [
        {"number": num, "brand": str(item.get("brand") or "").strip(), "classes": parse_classes(item.get("classes"))}
        for num, item in portfolio.items()
        if str(item.get("brand") or "").strip()
    ]

    for meta, rec in iter_rpi_processes(xml_path):
        rpi_number = meta["rpi"]
        publication_date = meta["publicationDate"]
        total_processes += 1
        number = rec["number"]
        tracked = portfolio.get(number)
        if tracked:
            matched_processes.add(number)
            for dispatch in rec["dispatches"]:
                name = dispatch["name"]
                rule = dispatch_rule(name)
                movement = {
                    "rpi": rpi_number,
                    "publicationDate": publication_date.isoformat(),
                    "processNumber": number,
                    "brand": tracked.get("brand", "Marca nao informada"),
                    "client": tracked.get("client", ""),
                    "classes": tracked.get("classes", ""),
                    "flowStage": rule.get("flow_stage", tracked.get("flowStage", "")),
                    "owner": tracked.get("owner", ""),
                    "previousAction": tracked.get("nextAction", ""),
                    "dispatchCode": dispatch["code"],
                    "dispatchName": name,
                    "complementaryText": dispatch.get("complementaryText", ""),
                    "severity": rule["severity"],
                    "status": rule.get("status", tracked.get("status", "")),
                    "nextAction": rule["action"],
                    "legalDeadline": "",
                    "internalDeadline": "",
                }
                if "legal_days" in rule:
                    movement["legalDeadline"] = (publication_date + timedelta(days=rule["legal_days"])).isoformat()
                if "internal_days" in rule:
                    movement["internalDeadline"] = (publication_date + timedelta(days=rule["internal_days"])).isoformat()
                movements.append(movement)
        elif detect_collisions and rec["brand"] and brand_targets:
            cand_classes = rec["classes"]
            last_disp = rec["dispatches"][-1] if rec["dispatches"] else {"code": "", "name": ""}
            for target in brand_targets:
                risk, sim = classify_collision_risk(target["brand"], target["classes"], rec["brand"], cand_classes)
                if risk in ("Alto", "Médio") and sim >= 0.65:
                    collisions.append({
                        "targetBrand": target["brand"],
                        "targetClasses": target["classes"],
                        "candidateNumber": number,
                        "candidateBrand": rec["brand"],
                        "candidateClasses": cand_classes,
                        "candidateHolders": "; ".join(rec["holders"]),
                        "dispatchCode": last_disp["code"],
                        "dispatchName": last_disp["name"],
                        "similarity": sim,
                        "risk": risk,
                    })

    if not rpi_number or publication_date is None:
        raise ValueError("XML sem identificação e data da revista.")
    collisions.sort(key=lambda item: (1 if item["risk"] == "Alto" else 0, item["similarity"]), reverse=True)
    return {
        "rpi": rpi_number or xml_path.stem,
        "publicationDate": publication_date.isoformat(),
        "xml": str(xml_path),
        "sourceSha256": sha256_file(xml_path),
        "officialPortal": "https://revistas.inpi.gov.br/rpi/",
        "totalProcesses": total_processes,
        "trackedProcesses": len(portfolio),
        "matchedProcesses": len(matched_processes),
        "movements": movements,
        "collisions": collisions[:50],
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
    }


def markdown(report: dict) -> str:
    lines = [
        f"# Monitoramento RPI {report['rpi']}",
        "",
        f"- Publicacao: {report['publicationDate']}",
        f"- Processos na revista: {report['totalProcesses']}",
        f"- Processos acompanhados: {report['trackedProcesses']}",
        f"- Processos encontrados: {report['matchedProcesses']}",
        f"- Despachos encontrados: {len(report['movements'])}",
        f"- Possiveis colidencias na edicao: {len(report.get('collisions', []))}",
        "",
        "> O XML e usado para triagem. Confira cada despacho no PDF oficial da secao V de Marcas antes de cumprir prazo ou tomar decisao processual.",
        "",
    ]
    ai_block = report.get("aiAnalysis")
    if ai_block and ai_block.get("summary"):
        lines += ["## Analise operacional (IA)", "", ai_block["summary"], ""]
    if not report["movements"]:
        lines += ["## Resultado", "", "Nenhuma movimentacao encontrada para a carteira monitorada.", ""]
    else:
        lines += ["## Movimentacoes", ""]
        for item in report["movements"]:
            lines += [
                f"### {item['brand']} - {item['processNumber']}",
                "",
                f"- Cliente: {item.get('client') or 'Nao informado'}",
                f"- Etapa atual: {item.get('flowStage') or 'Nao informada'}",
                f"- Despacho: `{item['dispatchCode']}` - {item['dispatchName']}",
                f"- Nivel: **{item['severity']}**",
                f"- Proxima acao: {item['nextAction']}",
            ]
            if item.get("complementaryText"):
                lines.append(f"- Texto complementar: {item['complementaryText']}")
            if item["legalDeadline"]:
                lines.append(f"- Prazo legal sugerido: {item['legalDeadline']}")
            if item["internalDeadline"]:
                lines.append(f"- Prazo interno sugerido: {item['internalDeadline']}")
            lines.append("")
    if report.get("collisions"):
        lines += ["## Colidencias potenciais na edicao", ""]
        for col in report["collisions"][:15]:
            lines.append(f"- **{col['candidateBrand']}** (`{col['candidateNumber']}`, classes {', '.join(col['candidateClasses'])}) vs. {col['targetBrand']} — Risco **{col['risk']}** ({int(col['similarity'] * 100)}%)")
        lines.append("")
    return "\n".join(lines)


def notify(report: dict, report_path: Path) -> None:
    import subprocess
    count = len(report["movements"])
    cols = len(report.get("collisions", []))
    title = f"MarcaFlow: RPI {report['rpi']}"
    message = f"{count} despacho(s), {cols} colidência(s). Relatorio: {report_path.name}"
    safe_message = str(message).replace('"', '\\"')
    safe_title = str(title).replace('"', '\\"')
    script = f'display notification "{safe_message}" with title "{safe_title}"'
    subprocess.run(["osascript", "-e", script], check=False)


def run_once(xml_path: Path, portfolio_path: Path, index_db: Optional[Path] = None, use_ai: bool = False, do_notify: bool = False) -> dict:
    portfolio = load_portfolio(portfolio_path)
    report = parse_rpi(xml_path, portfolio)
    if index_db:
        InpiIndexStore(index_db).ingest_rpi_xml(xml_path)
    if use_ai:
        report["aiAnalysis"] = analyze_findings_with_ai(report)
    return write_report(report, REPORTS, do_notify)


def write_report(report: dict, reports_dir: Path, do_notify: bool = False) -> dict:
    reports_dir.mkdir(parents=True, exist_ok=True)
    stem = f"monitoramento-RPI-{report['rpi']}"
    json_path = reports_dir / f"{stem}.json"
    md_path = reports_dir / f"{stem}.md"
    latest_path = reports_dir / "ultimo-monitoramento.md"
    content = markdown(report)
    for target, value in [(md_path, content), (latest_path, content), (json_path, json.dumps(report, ensure_ascii=False, indent=2) + "\n")]:
        temporary = target.with_suffix(target.suffix + ".tmp")
        temporary.write_text(value, encoding="utf-8")
        temporary.replace(target)

    print(f"RPI {report['rpi']}: {len(report['movements'])} despacho(s) e {len(report.get('collisions', []))} colidência(s) em {report['matchedProcesses']} processo(s).")
    print(f"Relatorio: {md_path}")
    print("Confira os despachos no PDF oficial da secao V de Marcas.")
    if do_notify:
        notify(report, md_path)
    return report


def newest_xml() -> Path:
    files = list(OUT.glob("RM*.xml"))
    if not files:
        raise RuntimeError("Nenhum XML encontrado. Execute baixar_rpi.py ou use --baixar.")
    return max(files, key=lambda path: path.stat().st_mtime)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--portfolio", type=Path, default=DEFAULT_PORTFOLIO)
    parser.add_argument("--xml", type=Path)
    parser.add_argument("--baixar", action="store_true", help="Baixa a RPI mais recente antes do cruzamento.")
    parser.add_argument("--index-db", type=Path, help="Grava também a edição em um banco SQLite FTS5 próprio.")
    parser.add_argument("--ai", action="store_true", help="Gera análise operacional via IA (com fallback determinístico).")
    parser.add_argument("--vigiar", action="store_true", help="Monitora o portal da RPI periodicamente até processar nova edição.")
    parser.add_argument("--intervalo", type=int, default=900, help="Segundos entre checagens no modo --vigiar.")
    parser.add_argument("--notify", action="store_true", help="Exibe notificacao local no macOS.")
    args = parser.parse_args()

    if args.vigiar:
        last_seen: Optional[str] = None
        while True:
            result = download_latest_rpi(OUT, skip_if_known=last_seen)
            if result["rpi"] != last_seen:
                run_once(result["xmlPath"], args.portfolio, args.index_db, args.ai, args.notify)
                last_seen = result["rpi"]
            time.sleep(max(60, args.intervalo))

    if args.baixar:
        result = download_latest_rpi(OUT)
        xml_path = result["xmlPath"]
    else:
        xml_path = args.xml or newest_xml()
    run_once(xml_path, args.portfolio, args.index_db, args.ai, args.notify)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Erro: {error}", file=sys.stderr)
        raise SystemExit(1)
