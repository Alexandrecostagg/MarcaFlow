#!/usr/bin/env python3
"""Núcleo compartilhado do índice próprio do INPI, parser XML da RPI, detecção de colidências e análise IA."""

from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import sqlite3
import unicodedata
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Iterable, Iterator, Optional

AFFINITY_GROUPS = (
    frozenset(("25", "35")),
    frozenset(("9", "42")),
    frozenset(("29", "30", "32", "43")),
    frozenset(("3", "44")),
    frozenset(("36", "45")),
    frozenset(("39", "43")),
)

PHONETIC_RULES = (
    (re.compile(r"ch"), "x"),
    (re.compile(r"lh"), "li"),
    (re.compile(r"nh"), "ni"),
    (re.compile(r"ph"), "f"),
    (re.compile(r"c([ei])"), r"s\1"),
    (re.compile(r"g([ei])"), r"j\1"),
    (re.compile(r"[çxz]"), "s"),
    (re.compile(r"[kq]"), "k"),
    (re.compile(r"w"), "v"),
    (re.compile(r"y"), "i"),
    (re.compile(r"h"), ""),
    (re.compile(r"([a-z])\1+"), r"\1"),
)


def digits(value: object) -> str:
    return re.sub(r"\D", "", str(value or ""))


def parse_date(value: Optional[str]) -> date:
    if not value:
        raise ValueError("Data da revista ausente; prazos não serão calculados.")
    for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value.strip(), fmt).date()
        except ValueError:
            pass
    raise ValueError(f"Data da revista invalida: {value}")


def normalize_text(value: object) -> str:
    decomposed = unicodedata.normalize("NFKD", str(value or ""))
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]", "", stripped.lower())


def phonetic_key(value: object) -> str:
    text = re.sub(r"[^a-z]", "", normalize_text(value))
    if not text:
        return ""
    for pattern, repl in PHONETIC_RULES:
        text = pattern.sub(repl, text)
    return text


def levenshtein_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ch_a in enumerate(a, start=1):
        curr = [i]
        for j, ch_b in enumerate(b, start=1):
            cost = 0 if ch_a == ch_b else 1
            curr.append(min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def similarity_score(brand_a: str, brand_b: str) -> float:
    norm_a, norm_b = normalize_text(brand_a), normalize_text(brand_b)
    if not norm_a or not norm_b:
        return 0.0
    if norm_a == norm_b:
        return 1.0
    if norm_a in norm_b or norm_b in norm_a:
        ratio = min(len(norm_a), len(norm_b)) / max(len(norm_a), len(norm_b))
        return round(max(0.8, ratio), 2)
    phon_a, phon_b = phonetic_key(brand_a), phonetic_key(brand_b)
    if phon_a and phon_a == phon_b:
        return 0.92
    dist_norm = 1.0 - (levenshtein_distance(norm_a, norm_b) / max(len(norm_a), len(norm_b)))
    dist_phon = 0.0
    if phon_a and phon_b:
        dist_phon = 1.0 - (levenshtein_distance(phon_a, phon_b) / max(len(phon_a), len(phon_b)))
    return round(max(dist_norm, dist_phon * 0.95), 2)


def parse_classes(raw: object) -> list[str]:
    return [item.strip() for item in str(raw or "").split(",") if item.strip()]


def classes_overlap_or_affinity(classes_a: Iterable[str], classes_b: Iterable[str]) -> tuple[bool, bool]:
    set_a = {str(c).strip() for c in classes_a if str(c).strip()}
    set_b = {str(c).strip() for c in classes_b if str(c).strip()}
    overlap = bool(set_a & set_b)
    affinity = any(bool(set_a & grp) and bool(set_b & grp) for grp in AFFINITY_GROUPS)
    return overlap, affinity


def classify_collision_risk(target_brand: str, target_classes: Iterable[str], candidate_brand: str, candidate_classes: Iterable[str]) -> tuple[str, float]:
    sim = similarity_score(target_brand, candidate_brand)
    overlap, affinity = classes_overlap_or_affinity(target_classes, candidate_classes)
    if sim >= 0.8 and (overlap or affinity):
        return "Alto", sim
    if sim >= 0.65 and (overlap or affinity):
        return "Médio", sim
    if sim >= 0.85:
        return "Médio", sim
    return "Baixo", sim


def dispatch_rule(name: str) -> dict:
    text = str(name or "").casefold()
    if "publicação de pedido" in text and "oposição" in text:
        return {"severity": "atencao", "status": "Publicado na RPI", "flow_stage": "Publicação", "action": "Monitorar prazo de oposicao", "legal_days": 60, "internal_days": 55}
    if "oposição" in text:
        return {"severity": "critico", "status": "Com oposição", "flow_stage": "Oposição", "action": "Preparar manifestacao a oposicao", "legal_days": 60, "internal_days": 55}
    if "exigência formal" in text:
        return {"severity": "critico", "status": "Com exigência", "flow_stage": "Exame", "action": "Responder exigencia formal", "legal_days": 5, "internal_days": 4}
    if "exigência" in text:
        return {"severity": "atencao", "status": "Com exigência", "flow_stage": "Exame", "action": "Responder exigencia", "legal_days": 60, "internal_days": 55}
    if "indeferimento" in text:
        return {"severity": "critico", "status": "Indeferido", "flow_stage": "Recurso", "action": "Avaliar recurso contra indeferimento", "legal_days": 60, "internal_days": 55}
    if "concessão de registro" in text:
        return {"severity": "informativo", "status": "Registrado", "flow_stage": "Registro", "action": "Baixar e arquivar certificado"}
    if "deferimento do pedido" in text:
        return {"severity": "informativo", "status": "Deferido", "flow_stage": "Concessão", "action": "Acompanhar concessao automatica"}
    return {"severity": "revisar", "action": "Conferir despacho no PDF oficial"}


def _clean_text(value: Optional[str]) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def extract_process_record(element: ET.Element) -> dict:
    number = digits(element.attrib.get("numero"))
    marca_el = element.find("./marca")
    brand = ""
    presentation = ""
    if marca_el is not None:
        presentation = _clean_text(marca_el.attrib.get("apresentacao"))
        brand = _clean_text(marca_el.findtext("./nome") or marca_el.attrib.get("nome"))
    if not brand:
        brand = _clean_text(element.attrib.get("nome"))

    classes = []
    for cls_el in element.findall("./lista-classe-nice/classe-nice"):
        code = _clean_text(cls_el.attrib.get("codigo"))
        if code and code not in classes:
            classes.append(code)

    holders = []
    for titular_el in element.findall("./titulares/titular"):
        holder = _clean_text(titular_el.attrib.get("nome-razao-social"))
        if holder and holder not in holders:
            holders.append(holder)

    attorney = _clean_text(element.findtext("./procurador"))
    dispatches = []
    for dispatch in element.findall("./despachos/despacho"):
        comp = _clean_text(dispatch.findtext("./texto-complementar"))
        dispatches.append({
            "code": _clean_text(dispatch.attrib.get("codigo")) or "Sem codigo",
            "name": _clean_text(dispatch.attrib.get("nome")) or "Despacho sem nome",
            "complementaryText": comp,
        })

    return {
        "number": number,
        "brand": brand,
        "presentation": presentation,
        "classes": classes,
        "holders": holders,
        "attorney": attorney,
        "dispatches": dispatches,
    }


def iter_rpi_processes(xml_path: Path) -> Iterator[tuple[dict, dict]]:
    meta: dict = {}
    for event, element in ET.iterparse(xml_path, events=("start", "end")):
        if event == "start" and element.tag == "revista":
            rpi_number = _clean_text(element.attrib.get("numero")) or xml_path.stem.removeprefix("RM")
            pub_date = parse_date(element.attrib.get("data"))
            meta = {"rpi": rpi_number, "publicationDate": pub_date}
        elif event == "end" and element.tag == "processo":
            if not meta.get("rpi") or not meta.get("publicationDate"):
                raise ValueError("XML sem identificação e data da revista.")
            yield meta, extract_process_record(element)
            element.clear()
    if not meta.get("rpi") or not meta.get("publicationDate"):
        raise ValueError("XML sem identificação e data da revista.")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class InpiIndexStore:
    """Banco SQLite FTS5 para indexação oficial de RPIs e Dados Abertos do INPI."""

    def __init__(self, db_path: Path | str):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=30, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS meta (
                    key TEXT PRIMARY KEY,
                    value TEXT
                );
                CREATE TABLE IF NOT EXISTS editions (
                    rpi TEXT PRIMARY KEY,
                    publication_date TEXT NOT NULL,
                    imported_at TEXT NOT NULL,
                    source_sha256 TEXT,
                    total_processes INTEGER NOT NULL DEFAULT 0,
                    source_name TEXT
                );
                CREATE TABLE IF NOT EXISTS processes (
                    number TEXT PRIMARY KEY,
                    brand TEXT NOT NULL DEFAULT '',
                    brand_norm TEXT NOT NULL DEFAULT '',
                    phonetic TEXT NOT NULL DEFAULT '',
                    presentation TEXT NOT NULL DEFAULT '',
                    classes TEXT NOT NULL DEFAULT '',
                    holders TEXT NOT NULL DEFAULT '',
                    attorney TEXT NOT NULL DEFAULT '',
                    last_rpi TEXT NOT NULL DEFAULT '',
                    last_publication_date TEXT NOT NULL DEFAULT '',
                    last_dispatch_code TEXT NOT NULL DEFAULT '',
                    last_dispatch_name TEXT NOT NULL DEFAULT '',
                    complementary_text TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_processes_phonetic ON processes(phonetic);
                CREATE INDEX IF NOT EXISTS idx_processes_last_rpi ON processes(last_rpi);
                CREATE TABLE IF NOT EXISTS dispatches (
                    id TEXT PRIMARY KEY,
                    process_number TEXT NOT NULL,
                    rpi TEXT NOT NULL,
                    publication_date TEXT NOT NULL,
                    dispatch_code TEXT NOT NULL,
                    dispatch_name TEXT NOT NULL,
                    complementary_text TEXT NOT NULL DEFAULT ''
                );
                CREATE INDEX IF NOT EXISTS idx_dispatches_rpi ON dispatches(rpi);
                CREATE INDEX IF NOT EXISTS idx_dispatches_proc ON dispatches(process_number);
                CREATE VIRTUAL TABLE IF NOT EXISTS processes_fts USING fts5(
                    number, brand, brand_norm, phonetic, holders, classes, last_dispatch_name, complementary_text,
                    content='processes', content_rowid='rowid'
                );
                CREATE TRIGGER IF NOT EXISTS processes_ai AFTER INSERT ON processes BEGIN
                    INSERT INTO processes_fts(rowid, number, brand, brand_norm, phonetic, holders, classes, last_dispatch_name, complementary_text)
                    VALUES (new.rowid, new.number, new.brand, new.brand_norm, new.phonetic, new.holders, new.classes, new.last_dispatch_name, new.complementary_text);
                END;
                CREATE TRIGGER IF NOT EXISTS processes_ad AFTER DELETE ON processes BEGIN
                    INSERT INTO processes_fts(processes_fts, rowid, number, brand, brand_norm, phonetic, holders, classes, last_dispatch_name, complementary_text)
                    VALUES ('delete', old.rowid, old.number, old.brand, old.brand_norm, old.phonetic, old.holders, old.classes, old.last_dispatch_name, old.complementary_text);
                END;
                CREATE TRIGGER IF NOT EXISTS processes_au AFTER UPDATE ON processes BEGIN
                    INSERT INTO processes_fts(processes_fts, rowid, number, brand, brand_norm, phonetic, holders, classes, last_dispatch_name, complementary_text)
                    VALUES ('delete', old.rowid, old.number, old.brand, old.brand_norm, old.phonetic, old.holders, old.classes, old.last_dispatch_name, old.complementary_text);
                    INSERT INTO processes_fts(rowid, number, brand, brand_norm, phonetic, holders, classes, last_dispatch_name, complementary_text)
                    VALUES (new.rowid, new.number, new.brand, new.brand_norm, new.phonetic, new.holders, new.classes, new.last_dispatch_name, new.complementary_text);
                END;
                """
            )

    def ingest_rpi_xml(self, xml_path: Path | str, source_name: str = "") -> dict:
        xml_file = Path(xml_path)
        digest = sha256_file(xml_file)
        now_iso = datetime.now().isoformat(timespec="seconds")
        total = 0
        rpi_id = ""
        pub_iso = ""

        with self._connect() as conn:
            for meta, rec in iter_rpi_processes(xml_file):
                rpi_id = meta["rpi"]
                pub_iso = meta["publicationDate"].isoformat()
                total += 1
                number = rec["number"]
                if not number:
                    continue
                last_disp = rec["dispatches"][-1] if rec["dispatches"] else {"code": "", "name": "", "complementaryText": ""}
                classes_str = ", ".join(rec["classes"])
                holders_str = "; ".join(rec["holders"])
                existing = conn.execute("SELECT brand, presentation, classes, holders, attorney FROM processes WHERE number = ?", (number,)).fetchone()
                brand = rec["brand"] or (existing["brand"] if existing else "")
                presentation = rec["presentation"] or (existing["presentation"] if existing else "")
                classes_final = classes_str or (existing["classes"] if existing else "")
                holders_final = holders_str or (existing["holders"] if existing else "")
                attorney_final = rec["attorney"] or (existing["attorney"] if existing else "")
                conn.execute(
                    """
                    INSERT INTO processes (
                        number, brand, brand_norm, phonetic, presentation, classes, holders, attorney,
                        last_rpi, last_publication_date, last_dispatch_code, last_dispatch_name, complementary_text, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(number) DO UPDATE SET
                        brand = excluded.brand,
                        brand_norm = excluded.brand_norm,
                        phonetic = excluded.phonetic,
                        presentation = excluded.presentation,
                        classes = excluded.classes,
                        holders = excluded.holders,
                        attorney = excluded.attorney,
                        last_rpi = CASE WHEN excluded.last_publication_date >= processes.last_publication_date THEN excluded.last_rpi ELSE processes.last_rpi END,
                        last_publication_date = CASE WHEN excluded.last_publication_date >= processes.last_publication_date THEN excluded.last_publication_date ELSE processes.last_publication_date END,
                        last_dispatch_code = CASE WHEN excluded.last_publication_date >= processes.last_publication_date THEN excluded.last_dispatch_code ELSE processes.last_dispatch_code END,
                        last_dispatch_name = CASE WHEN excluded.last_publication_date >= processes.last_publication_date THEN excluded.last_dispatch_name ELSE processes.last_dispatch_name END,
                        complementary_text = CASE WHEN excluded.last_publication_date >= processes.last_publication_date THEN excluded.complementary_text ELSE processes.complementary_text END,
                        updated_at = excluded.updated_at
                    """,
                    (
                        number, brand, normalize_text(brand), phonetic_key(brand), presentation, classes_final,
                        holders_final, attorney_final, rpi_id, pub_iso, last_disp["code"], last_disp["name"],
                        last_disp["complementaryText"], now_iso,
                    ),
                )
                for disp in rec["dispatches"]:
                    disp_id = f"{rpi_id}:{number}:{disp['code']}"
                    conn.execute(
                        """
                        INSERT INTO dispatches (id, process_number, rpi, publication_date, dispatch_code, dispatch_name, complementary_text)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            dispatch_name = excluded.dispatch_name,
                            complementary_text = excluded.complementary_text
                        """,
                        (disp_id, number, rpi_id, pub_iso, disp["code"], disp["name"], disp["complementaryText"]),
                    )

            if not rpi_id or not pub_iso or total == 0:
                raise ValueError("XML sem processos; edição não foi indexada.")
            conn.execute(
                """
                INSERT INTO editions (rpi, publication_date, imported_at, source_sha256, total_processes, source_name)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(rpi) DO UPDATE SET
                    publication_date = excluded.publication_date,
                    imported_at = excluded.imported_at,
                    source_sha256 = excluded.source_sha256,
                    total_processes = excluded.total_processes,
                    source_name = excluded.source_name
                """,
                (rpi_id, pub_iso, now_iso, digest, total, source_name or xml_file.name),
            )
            latest = conn.execute("SELECT rpi, publication_date FROM editions ORDER BY publication_date DESC, CAST(rpi AS INTEGER) DESC LIMIT 1").fetchone()
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('last_rpi', ?)", (latest["rpi"],))
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('last_publication_date', ?)", (latest["publication_date"],))
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('last_synced_at', ?)", (now_iso,))
            editions_count = conn.execute("SELECT COUNT(*) FROM editions").fetchone()[0]

        return {
            "rpi": rpi_id,
            "publicationDate": pub_iso,
            "totalProcesses": total,
            "sourceSha256": digest,
            "editionsCount": editions_count,
        }

    def ingest_open_data_csv(self, csv_path: Path | str) -> int:
        """Importa carga histórica CSV (Dados Abertos) com colunas flexíveis de processo/marca/classe/titular."""
        file = Path(csv_path)
        now_iso = datetime.now().isoformat(timespec="seconds")
        inserted = 0
        with file.open("r", encoding="utf-8-sig", newline="") as handle, self._connect() as conn:
            sample = handle.read(4096)
            handle.seek(0)
            delimiter = ";" if sample.count(";") > sample.count(",") else ","
            reader = csv.DictReader(handle, delimiter=delimiter)
            for row in reader:
                norm_row = {normalize_text(k): _clean_text(v) for k, v in row.items() if k}
                number = digits(norm_row.get("numerodoprocesso") or norm_row.get("processo") or norm_row.get("numero") or norm_row.get("number"))
                brand = norm_row.get("marca") or norm_row.get("brand") or norm_row.get("nomemarca") or ""
                classes = norm_row.get("classes") or norm_row.get("classe") or norm_row.get("classenice") or ""
                holders = norm_row.get("titular") or norm_row.get("holders") or norm_row.get("cliente") or ""
                status = norm_row.get("status") or norm_row.get("situacao") or ""
                if not number and not brand:
                    continue
                key = number or f"csv-{hashlib.sha1(f'{brand}:{classes}:{holders}'.encode()).hexdigest()[:12]}"
                conn.execute(
                    """
                    INSERT INTO processes (
                        number, brand, brand_norm, phonetic, presentation, classes, holders, attorney,
                        last_rpi, last_publication_date, last_dispatch_code, last_dispatch_name, complementary_text, updated_at
                    ) VALUES (?, ?, ?, ?, '', ?, ?, '', 'DADOS-ABERTOS', '', '', ?, '', ?)
                    ON CONFLICT(number) DO UPDATE SET
                        brand = COALESCE(NULLIF(excluded.brand, ''), processes.brand),
                        brand_norm = COALESCE(NULLIF(excluded.brand_norm, ''), processes.brand_norm),
                        phonetic = COALESCE(NULLIF(excluded.phonetic, ''), processes.phonetic),
                        classes = COALESCE(NULLIF(excluded.classes, ''), processes.classes),
                        holders = COALESCE(NULLIF(excluded.holders, ''), processes.holders),
                        updated_at = excluded.updated_at
                    """,
                    (key, brand, normalize_text(brand), phonetic_key(brand), classes, holders, status, now_iso),
                )
                inserted += 1
        return inserted

    def get_status(self) -> dict:
        with self._connect() as conn:
            meta_rows = {row["key"]: row["value"] for row in conn.execute("SELECT key, value FROM meta")}
            editions = [dict(row) for row in conn.execute("SELECT * FROM editions ORDER BY publication_date DESC, rpi DESC LIMIT 12")]
            editions_count = conn.execute("SELECT COUNT(*) FROM editions").fetchone()[0]
            total_processes = conn.execute("SELECT COUNT(*) FROM processes").fetchone()[0]
        return {
            "ok": True,
            "lastRpi": meta_rows.get("last_rpi", ""),
            "lastPublicationDate": meta_rows.get("last_publication_date", ""),
            "lastSyncedAt": meta_rows.get("last_synced_at", ""),
            "totalProcesses": total_processes,
            "editionsCount": editions_count,
            "coverage": "imported-editions-only",
            "editions": editions,
        }

    def get_process(self, number: str) -> Optional[dict]:
        clean = digits(number)
        if not clean:
            return None
        with self._connect() as conn:
            proc = conn.execute("SELECT * FROM processes WHERE number = ?", (clean,)).fetchone()
            if not proc:
                return None
            disp = conn.execute(
                "SELECT rpi, publication_date, dispatch_code, dispatch_name, complementary_text FROM dispatches WHERE process_number = ? ORDER BY publication_date DESC, rpi DESC",
                (clean,),
            ).fetchall()
        data = dict(proc)
        data["classesList"] = parse_classes(data.get("classes"))
        data["dispatches"] = [dict(row) for row in disp]
        return data

    def search(self, query: str = "", classes: Optional[Iterable[str]] = None, number: str = "", limit: int = 30) -> list[dict]:
        req_classes = [str(c).strip() for c in (classes or []) if str(c).strip()]
        capped = max(1, min(int(limit or 30), 100))
        num_clean = digits(number or (query if re.fullmatch(r"\D*\d{6,}\D*", str(query or "")) else ""))
        rows: dict[str, sqlite3.Row] = {}

        with self._connect() as conn:
            if num_clean:
                for row in conn.execute("SELECT * FROM processes WHERE number = ? OR number LIKE ? LIMIT ?", (num_clean, f"{num_clean}%", capped)):
                    rows[row["number"]] = row

            terms = [re.sub(r"[^a-z0-9]", "", token.lower()) for token in re.split(r"\s+", str(query or "")) if len(re.sub(r"[^a-z0-9]", "", token.lower())) >= 2]
            if terms:
                fts_expr = " OR ".join(f'"{t}"*' for t in terms[:6])
                try:
                    for row in conn.execute(
                        "SELECT p.* FROM processes_fts f JOIN processes p ON p.rowid = f.rowid WHERE processes_fts MATCH ? LIMIT ?",
                        (fts_expr, capped * 3),
                    ):
                        rows.setdefault(row["number"], row)
                except sqlite3.OperationalError:
                    pass
                phon = phonetic_key(query)
                if phon:
                    for row in conn.execute("SELECT * FROM processes WHERE phonetic = ? OR phonetic LIKE ? LIMIT ?", (phon, f"{phon[:5]}%", capped * 2)):
                        rows.setdefault(row["number"], row)

        results = []
        for row in rows.values():
            rec = dict(row)
            cls_list = parse_classes(rec.get("classes"))
            if req_classes:
                overlap, affinity = classes_overlap_or_affinity(req_classes, cls_list)
                if not overlap and not affinity:
                    continue
            risk, sim = classify_collision_risk(query or rec["brand"], req_classes, rec["brand"], cls_list)
            results.append({
                "number": rec["number"],
                "brand": rec["brand"],
                "presentation": rec["presentation"],
                "classes": cls_list,
                "holders": rec["holders"],
                "attorney": rec["attorney"],
                "lastRpi": rec["last_rpi"],
                "lastPublicationDate": rec["last_publication_date"],
                "lastDispatchCode": rec["last_dispatch_code"],
                "lastDispatchName": rec["last_dispatch_name"],
                "complementaryText": rec["complementary_text"],
                "similarity": sim,
                "risk": risk,
            })

        order = {"Alto": 3, "Médio": 2, "Baixo": 1}
        results.sort(key=lambda item: (order.get(item["risk"], 0), item["similarity"]), reverse=True)
        return results[:capped]

    def analyze_portfolio(self, portfolio_processes: list[dict], rpi: Optional[str] = None) -> dict:
        with self._connect() as conn:
            if rpi:
                edition = conn.execute("SELECT * FROM editions WHERE rpi = ?", (str(rpi),)).fetchone()
            else:
                edition = conn.execute("SELECT * FROM editions ORDER BY publication_date DESC, rpi DESC LIMIT 1").fetchone()
            if not edition:
                raise ValueError("Nenhuma edição da RPI indexada no serviço.")
            target_rpi = edition["rpi"]
            pub_iso = edition["publication_date"]
            pub_date = parse_date(pub_iso)

            by_number = {}
            numbered_items = []
            for item in portfolio_processes:
                num = digits(item.get("number"))
                if num:
                    by_number[num] = item
                if str(item.get("brand") or "").strip():
                    numbered_items.append({
                        "id": item.get("id", ""),
                        "number": num,
                        "brand": str(item.get("brand") or "").strip(),
                        "classes": parse_classes(item.get("classes")),
                    })

            movements = []
            matched_numbers = set()
            for num, tracked in by_number.items():
                disp_rows = conn.execute(
                    "SELECT dispatch_code, dispatch_name, complementary_text FROM dispatches WHERE rpi = ? AND process_number = ?",
                    (target_rpi, num),
                ).fetchall()
                for row in disp_rows:
                    matched_numbers.add(num)
                    rule = dispatch_rule(row["dispatch_name"])
                    mov = {
                        "rpi": target_rpi,
                        "publicationDate": pub_iso,
                        "processNumber": num,
                        "brand": tracked.get("brand") or "Marca nao informada",
                        "client": tracked.get("client", ""),
                        "classes": tracked.get("classes", ""),
                        "owner": tracked.get("owner", ""),
                        "previousAction": tracked.get("nextAction", ""),
                        "dispatchCode": row["dispatch_code"],
                        "dispatchName": row["dispatch_name"],
                        "complementaryText": row["complementary_text"],
                        "severity": rule["severity"],
                        "status": rule.get("status", tracked.get("status", "")),
                        "flowStage": rule.get("flow_stage", tracked.get("flowStage", "")),
                        "nextAction": rule["action"],
                        "legalDeadline": (pub_date + timedelta(days=rule["legal_days"])).isoformat() if "legal_days" in rule else "",
                        "internalDeadline": (pub_date + timedelta(days=rule["internal_days"])).isoformat() if "internal_days" in rule else "",
                    }
                    movements.append(mov)

            collisions = []
            if numbered_items:
                candidates = conn.execute(
                    "SELECT number, brand, classes, holders, last_dispatch_code, last_dispatch_name FROM processes WHERE last_rpi = ? AND brand != ''",
                    (target_rpi,),
                ).fetchall()
                for cand in candidates:
                    if cand["number"] in by_number:
                        continue
                    cand_classes = parse_classes(cand["classes"])
                    for item in numbered_items:
                        risk, sim = classify_collision_risk(item["brand"], item["classes"], cand["brand"], cand_classes)
                        if risk in ("Alto", "Médio") and sim >= 0.65:
                            collisions.append({
                                "targetProcessId": item["id"],
                                "targetBrand": item["brand"],
                                "targetClasses": item["classes"],
                                "candidateNumber": cand["number"],
                                "candidateBrand": cand["brand"],
                                "candidateClasses": cand_classes,
                                "candidateHolders": cand["holders"],
                                "dispatchCode": cand["last_dispatch_code"],
                                "dispatchName": cand["last_dispatch_name"],
                                "similarity": sim,
                                "risk": risk,
                            })
            collisions.sort(key=lambda c: (1 if c["risk"] == "Alto" else 0, c["similarity"]), reverse=True)

        return {
            "rpi": target_rpi,
            "publicationDate": pub_iso,
            "sourceSha256": edition["source_sha256"],
            "totalProcesses": edition["total_processes"],
            "trackedProcesses": len(by_number),
            "matchedProcesses": len(matched_numbers),
            "movements": movements,
            "collisions": collisions[:50],
        }


def build_deterministic_ai_summary(findings: dict) -> str:
    rpi = findings.get("rpi", "N/A")
    pub = findings.get("publicationDate", "")
    movements = findings.get("movements", [])
    collisions = findings.get("collisions", [])
    lines = [f"Triagem automática da RPI {rpi} ({pub}): {len(movements)} despacho(s) na carteira e {len(collisions)} possível(is) colidência(s) na edição."]
    for mov in movements[:10]:
        comp = f" — Detalhe: {mov['complementaryText'][:220]}" if mov.get("complementaryText") else ""
        deadline = f" (Prazo legal sugerido: {mov['legalDeadline']})" if mov.get("legalDeadline") else ""
        lines.append(f"- [{mov['severity'].upper()}] {mov['brand']} ({mov['processNumber']}): {mov['dispatchCode']} {mov['dispatchName']} → {mov['nextAction']}{deadline}{comp}")
    for col in collisions[:10]:
        lines.append(f"- [COLIDÊNCIA {col['risk'].upper()} {int(col['similarity'] * 100)}%] {col['candidateBrand']} (proc. {col['candidateNumber']}, classes {', '.join(col['candidateClasses'])}) vs. {col['targetBrand']}")
    lines.append("Confira cada despacho e colidência no PDF oficial da Seção V de Marcas e no pePI antes de cumprir prazos ou protocolar manifestações.")
    return "\n".join(lines)


def analyze_findings_with_ai(findings: dict, config: Optional[dict] = None) -> dict:
    cfg = config or {}
    api_base = str(cfg.get("apiBase") or os.environ.get("AI_API_BASE") or "https://api.deepseek.com/chat/completions").strip()
    api_key = str(cfg.get("apiKey") or os.environ.get("AI_API_KEY") or os.environ.get("DEEPSEEK_API_KEY") or "").strip()
    model = str(cfg.get("model") or os.environ.get("AI_MODEL") or os.environ.get("DEEPSEEK_MODEL") or "deepseek-v4-flash").strip()
    is_deepseek = "api.deepseek.com" in api_base

    if not findings.get("movements") and not findings.get("collisions"):
        return {
            "summary": f"RPI {findings.get('rpi', '')}: nenhum despacho direto nem colidência suspeita encontrada para os processos analisados.",
            "model": "deterministic",
            "fallback": True,
        }

    if is_deepseek and not api_key:
        return {"summary": build_deterministic_ai_summary(findings), "model": "deterministic", "fallback": True}

    compact_movements = [
        {
            "brand": m.get("brand"),
            "number": m.get("processNumber"),
            "code": m.get("dispatchCode"),
            "name": m.get("dispatchName"),
            "complementaryText": str(m.get("complementaryText") or "")[:500],
            "legalDeadline": m.get("legalDeadline"),
            "nextAction": m.get("nextAction"),
        }
        for m in findings.get("movements", [])[:20]
    ]
    compact_collisions = [
        {
            "targetBrand": c.get("targetBrand"),
            "candidateBrand": c.get("candidateBrand"),
            "candidateNumber": c.get("candidateNumber"),
            "classes": c.get("candidateClasses"),
            "similarity": c.get("similarity"),
            "risk": c.get("risk"),
        }
        for c in findings.get("collisions", [])[:20]
    ]
    prompt = json.dumps(
        {
            "rpi": findings.get("rpi"),
            "publicationDate": findings.get("publicationDate"),
            "movements": compact_movements,
            "collisions": compact_collisions,
        },
        ensure_ascii=False,
    )

    headers = {"content-type": "application/json"}
    if api_key:
        headers["authorization"] = f"Bearer {api_key}"

    body = json.dumps({
        "model": model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Você é o analista operacional de Marcas do MarcaFlow. "
                    "Analise os despachos casados da RPI (incluindo texto-complementar) e possíveis colidências fonéticas/classes listadas no JSON. "
                    "Entregue um resumo prático em português do Brasil com: 1) Ações urgentes e prazos; 2) Pontos críticos dos despachos/exigências/indeferimentos; "
                    "3) Triagem das colidências encontradas. Não invente processos fora do JSON e sempre lembre de conferir o PDF oficial da RPI."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 900,
        "stream": False,
    }).encode("utf-8")

    request = urllib.request.Request(api_base, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            parsed = json.loads(response.read().decode("utf-8"))
        text = str(parsed.get("choices", [{}])[0].get("message", {}).get("content", "")).strip()
        if text:
            return {"summary": text, "model": model, "fallback": False}
    except (urllib.error.URLError, TimeoutError, ValueError, KeyError):
        pass

    return {"summary": build_deterministic_ai_summary(findings), "model": "deterministic", "fallback": True}
