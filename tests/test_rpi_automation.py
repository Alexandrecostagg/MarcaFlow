import importlib.util
import io
import json
from pathlib import Path
import plistlib
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "services/inpi-index"))
import baixar_rpi
import rpi_sync
from inpi_core import InpiIndexStore
from test_monitor import SAMPLE_XML, inpi_server

spec = importlib.util.spec_from_file_location("rpi_install", ROOT / "scripts/install-rpi-macos.py")
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


def xml(edition):
    return SAMPLE_XML.replace('numero="2999"', f'numero="{edition}"')


def archive(content):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as zipped:
        zipped.writestr("nested/rpi.xml", content)
    return data.getvalue()


class AutomationTests(unittest.TestCase):
    def test_invalid_download_preserves_previous_file_and_rejects_wrong_edition(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            previous = root / "RM3000.xml"
            previous.write_text("previous-valid-copy", encoding="utf-8")
            for invalid in (b"truncated ZIP", archive("<revista"), archive(xml(2999))):
                with patch.object(baixar_rpi, "fetch", return_value=invalid):
                    with self.assertRaises((ValueError, zipfile.BadZipFile, baixar_rpi.ET.ParseError)):
                        baixar_rpi.download_edition("https://revistas.inpi.gov.br/txt/RM3000.zip", root)
                self.assertEqual(previous.read_text(), "previous-valid-copy")
            with patch.object(baixar_rpi, "fetch", return_value=archive(xml(3000))):
                baixar_rpi.download_edition("https://revistas.inpi.gov.br/txt/RM3000.zip", root)
            self.assertIn('numero="3000"', previous.read_text())

    def test_catchup_stops_at_failure_and_resumes_without_skipping_editions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = InpiIndexStore(root / "index.db")
            for edition in (2999, 3000, 3001):
                (root / f"RM{edition}.xml").write_text(xml(edition), encoding="utf-8")
            store.ingest_rpi_xml(root / "RM2999.xml")
            calls = []

            def download(url, work):
                edition = baixar_rpi.extract_edition_number(url)
                calls.append(edition)
                if edition == "3001" and len(calls) == 2:
                    raise OSError("network-down-synthetic")
                return {"xmlPath": root / f"RM{edition}.xml"}

            portal = b'<a href="/txt/RM3001.zip">RPI</a>'
            with patch.object(rpi_sync, "fetch", return_value=portal), patch.object(rpi_sync, "download_edition", side_effect=download):
                with self.assertRaises(OSError):
                    rpi_sync.sync_latest_rpi(store, root)
                self.assertEqual(store.get_status()["lastRpi"], "3000")
                result = rpi_sync.sync_latest_rpi(store, root)
                self.assertEqual(result["lastRpi"], "3001")
                self.assertEqual(result["editionsCount"], 3)
                self.assertFalse(rpi_sync.sync_latest_rpi(store, root)["updated"])
            self.assertEqual(calls, ["3000", "3001", "3001"])
            store.ingest_rpi_xml(root / "RM2999.xml")
            self.assertEqual(store.get_status()["lastRpi"], "3001")

    def test_report_failure_is_retried_before_advancing_the_index(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = InpiIndexStore(root / "index.db")
            (root / "RM2999.xml").write_text(xml(2999), encoding="utf-8")
            store.ingest_rpi_xml(root / "RM2999.xml")
            with patch.object(rpi_sync, "fetch", return_value=b'<a href="/txt/RM3000.zip">RPI</a>'), patch.object(rpi_sync, "download_edition") as download:
                with self.assertRaisesRegex(OSError, "report"):
                    rpi_sync.sync_latest_rpi(store, root, on_edition=lambda _: (_ for _ in ()).throw(OSError("report")))
                download.assert_not_called()
                self.assertEqual(store.get_status()["lastRpi"], "2999")

    def test_watcher_records_failure_and_success_durably(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = InpiIndexStore(root / "index.db")
            watcher = inpi_server.RpiWatcher(store, root, reports_dir=root / "reports")
            with patch.object(inpi_server, "sync_latest_rpi", side_effect=OSError("offline")):
                with self.assertRaises(OSError):
                    watcher.sync_once()
            path = root / "reports/rpi-status.json"
            self.assertEqual(json.loads(path.read_text())["lastError"], "offline")
            self.assertEqual(watcher.last_success_at, "")
            with patch.object(inpi_server, "sync_latest_rpi", return_value={"updated": False}):
                watcher.sync_once()
            status = json.loads(path.read_text())
            self.assertEqual(status["lastError"], "")
            self.assertTrue(status["lastSuccessAt"])
            restarted = inpi_server.RpiWatcher(store, root, reports_dir=root / "reports")
            self.assertEqual(restarted.last_success_at, status["lastSuccessAt"])

    def test_empty_portfolio_does_not_block_global_index_sync(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            portfolio = root / "portfolio.json"
            portfolio.write_text('{"processes": []}')
            store = InpiIndexStore(root / "index.db")
            watcher = inpi_server.RpiWatcher(store, root, portfolio_path=portfolio, reports_dir=root / "reports")

            def synchronize(store, work_dir, on_edition):
                on_edition("3000")
                return {"updated": False}

            with patch.object(inpi_server, "sync_latest_rpi", side_effect=synchronize):
                watcher.sync_once()
            self.assertEqual(watcher.status()["portfolioStatus"], "empty")
            self.assertEqual(watcher.last_error, "")
            self.assertTrue(watcher.last_success_at)

    def test_install_uses_unprotected_runtime_and_preserves_existing_data(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            project = root / "Documents/MarcaFlow"
            for name in installer.SOURCES:
                target = project / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("# fixture\n", encoding="utf-8")
            (project / "carteira-monitorada.json").write_text('{"processes": []}')
            (project / "data").mkdir()
            with sqlite3.connect(project / "data/inpi-index.db") as conn:
                conn.execute("CREATE TABLE sample(value TEXT)")
                conn.execute("INSERT INTO sample VALUES ('preserved')")
            metadata = installer.prepare_install(project, root / "Library", "/usr/bin/python3", "/usr/local/bin/node")
            runtime = Path(metadata["runtime"])
            for path in metadata["agents"]:
                definition = plistlib.loads(Path(path).read_bytes())
                self.assertNotIn("Documents", json.dumps(definition))
                self.assertTrue(definition["RunAtLoad"])
            service = plistlib.loads(Path(metadata["agents"][0]).read_bytes())
            self.assertTrue(service["KeepAlive"])
            self.assertEqual(service["EnvironmentVariables"]["BIND_HOST"], "127.0.0.1")
            with sqlite3.connect(runtime / "data/inpi-index.db") as conn:
                self.assertEqual(conn.execute("SELECT value FROM sample").fetchone()[0], "preserved")
                conn.execute("UPDATE sample SET value='runtime-newer'")
            (runtime / "carteira-monitorada.json").write_text("operator-updated")
            installer.prepare_install(project, root / "Library", "/usr/bin/python3", "/usr/local/bin/node")
            self.assertEqual((runtime / "carteira-monitorada.json").read_text(), "operator-updated")
            with sqlite3.connect(runtime / "data/inpi-index.db") as conn:
                self.assertEqual(conn.execute("SELECT value FROM sample").fetchone()[0], "runtime-newer")

            secrets = runtime / "secrets"
            secrets.mkdir()
            (secrets / "inpi-service-token").write_text("synthetic-" + "x" * 32)
            (secrets / "cloudflare-tunnel-token").write_text("synthetic-tunnel-token")
            with patch.object(installer.shutil, "which", return_value="/opt/homebrew/bin/cloudflared"):
                installed = installer.prepare_install(project, root / "Library", "/usr/bin/python3", "/usr/local/bin/node")
            self.assertEqual(len(installed["agents"]), 3)
            tunnel = plistlib.loads(Path(installed["agents"][2]).read_bytes())
            self.assertTrue(tunnel["KeepAlive"])
            self.assertIn("--token-file", tunnel["ProgramArguments"])
            self.assertNotIn("synthetic-tunnel-token", json.dumps(tunnel))
            origin = plistlib.loads(Path(installed["agents"][0]).read_bytes())
            self.assertTrue(origin["EnvironmentVariables"]["INPI_SERVICE_TOKEN_FILE"].endswith("/inpi-service-token"))

            (project / "ops").mkdir()
            (project / "ops/inpi-cloud.json").write_text('{"hosting":"cloudflare-sqlite"}')
            cloud = installer.prepare_install(project, root / "Library", "/usr/bin/python3", "/usr/local/bin/node")
            self.assertEqual(cloud["mode"], "cloud-monitor")
            self.assertEqual(len(cloud["agents"]), 1)
            self.assertIn("production-monitor", cloud["agents"][0])
            with sqlite3.connect(runtime / "data/inpi-index.db") as conn:
                self.assertEqual(conn.execute("SELECT value FROM sample").fetchone()[0], "runtime-newer")

    def test_origin_reads_private_token_file_and_never_falls_back_when_file_is_invalid(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "token"
            token = "synthetic-" + "x" * 32
            path.write_text(token)
            self.assertEqual(inpi_server.read_service_token({"INPI_SERVICE_TOKEN_FILE": str(path)}), token)
            path.write_text("")
            with self.assertRaises(RuntimeError):
                inpi_server.read_service_token({"INPI_SERVICE_TOKEN_FILE": str(path)})
            with self.assertRaises(RuntimeError):
                inpi_server.read_service_token({"INPI_SERVICE_TOKEN_FILE": str(path), "INPI_SERVICE_TOKEN": token})
            path.unlink()
            with self.assertRaises(FileNotFoundError):
                inpi_server.read_service_token({"INPI_SERVICE_TOKEN_FILE": str(path)})


if __name__ == "__main__":
    unittest.main()
