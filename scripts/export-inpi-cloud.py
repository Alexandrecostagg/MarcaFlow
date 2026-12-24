#!/usr/bin/env python3
"""Exporta somente registros públicos INPI de um snapshot SQLite consistente."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'services/inpi-index'))
from inpi_core import InpiIndexStore  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()


def partition(records, prefix):
    if len(records) <= 500 and len(encode(records)) <= 512000:
        return [{'prefix': prefix, 'records': records}]
    children = {}
    for record in records:
        if len(record['number']) <= len(prefix):
            raise ValueError('Registro excede o limite de bloco.')
        children.setdefault(record['number'][:len(prefix) + 1], []).append(record)
    return [group for key, rows in sorted(children.items()) for group in partition(rows, key)]


def export(source, output):
    output.mkdir(parents=True, exist_ok=True)
    snapshot = output / '.snapshot.db'
    try:
        with sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True) as original:
            with sqlite3.connect(snapshot) as target:
                original.backup(target)
                if target.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                    raise ValueError('Snapshot inválido.')
        status = InpiIndexStore(snapshot).get_status()
        with sqlite3.connect(snapshot) as db:
            db.row_factory = sqlite3.Row
            records = {r['number']: {**dict(r), 'history': []} for r in db.execute('SELECT * FROM processes ORDER BY number')}
            for row in db.execute('SELECT process_number,rpi,publication_date,dispatch_code,dispatch_name,complementary_text FROM dispatches ORDER BY publication_date,rpi'):
                event = dict(row)
                record = records.get(event.pop('process_number'))
                if record is not None:
                    record['history'].append(event)
        initial = {}
        for record in records.values():
            initial.setdefault(record['number'][:3], []).append(record)
        groups = [g for key, rows in sorted(initial.items()) for g in partition(rows, key)]
        parts, current, size = [], [], 0
        for group in groups:
            length = len(encode(group))
            if current and (size + length > 4 * 1024 * 1024 or len(current) >= 100):
                parts.append(current)
                current, size = [], 0
            current.append(group)
            size += length
        if current:
            parts.append(current)
        manifest = {'version': 1, 'status': status, 'packs': len(groups), 'parts': []}
        for i, groups_part in enumerate(parts):
            data = encode({'groups': groups_part})
            name = f'{i:04d}.json'
            (output / name).write_bytes(data)
            manifest['parts'].append({'file': name, 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)})
        manifest['generation'] = hashlib.sha256(encode(manifest)).hexdigest()
        (output / 'manifest.json').write_bytes(encode(manifest))
        return {'totalProcesses': status['totalProcesses'], 'lastRpi': status['lastRpi'], 'packs': len(groups), 'parts': len(parts), 'bytes': sum(p['bytes'] for p in manifest['parts']), 'generation': manifest['generation']}
    finally:
        snapshot.unlink(missing_ok=True)
        Path(str(snapshot) + '-wal').unlink(missing_ok=True)
        Path(str(snapshot) + '-shm').unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(export(args.db, args.out), indent=2))
