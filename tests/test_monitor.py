import importlib.util
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "services" / "inpi-index"))

from baixar_rpi import find_latest_zip  # noqa: E402
from monitorar_rpi import parse_rpi, parse_date  # noqa: E402
from inpi_core import InpiIndexStore, analyze_findings_with_ai  # noqa: E402

_SERVER_SPEC = importlib.util.spec_from_file_location("inpi_server", ROOT / "services" / "inpi-index" / "server.py")
assert _SERVER_SPEC and _SERVER_SPEC.loader
inpi_server = importlib.util.module_from_spec(_SERVER_SPEC)
_SERVER_SPEC.loader.exec_module(inpi_server)


SAMPLE_XML = """<?xml version="1.0" encoding="UTF-8" ?>
<revista numero="2999" data="11/12/2026">
  <processo numero="936917970">
    <despachos>
      <despacho codigo="IPAS136" nome="Exigência de mérito">
        <texto-complementar>Apresente procuração assinada pelo titular.</texto-complementar>
      </despacho>
    </despachos>
    <titulares>
      <titular nome-razao-social="TITULAR SINTETICO LTDA" pais="BR" uf="SP"/>
    </titulares>
    <marca apresentacao="Nominativa"><nome>AURORA SUL</nome></marca>
    <lista-classe-nice>
      <classe-nice codigo="35"><status>Em exame</status></classe-nice>
    </lista-classe-nice>
  </processo>
  <processo numero="999000111">
    <despachos>
      <despacho codigo="IPAS009" nome="Publicação de pedido de registro para oposição"/>
    </despachos>
    <titulares>
      <titular nome-razao-social="TERCEIRO SINTETICO SA" pais="BR" uf="RJ"/>
    </titulares>
    <marca apresentacao="Nominativa"><nome>Payxão</nome></marca>
    <lista-classe-nice>
      <classe-nice codigo="41"><status>Publicado</status></classe-nice>
    </lista-classe-nice>
  </processo>
</revista>
"""


class MonitorTests(unittest.TestCase):
    def test_sample_tracks_three_movements_with_provenance(self):
        portfolio = {number: {"brand": "Sintética"} for number in ("927845610", "927701482", "925221094")}
        report = parse_rpi(Path("amostras/RM-DEMO.xml"), portfolio)
        self.assertEqual(report["matchedProcesses"], 3)
        self.assertEqual(len(report["movements"]), 3)
        self.assertEqual(len(report["sourceSha256"]), 64)
        self.assertEqual(report["publicationDate"], "2026-06-02")

    def test_dates_are_required_instead_of_using_today(self):
        with self.assertRaises(ValueError):
            parse_date(None)
        with tempfile.TemporaryDirectory() as temporary:
            file = Path(temporary) / "invalid.xml"
            file.write_text('<revista numero="123"><processo numero="1"/></revista>', encoding="utf-8")
            with self.assertRaises(ValueError):
                parse_rpi(file, {})

    def test_latest_edition_uses_rpi_links_instead_of_years(self):
        html = '<a href="/txt/RM3001.zip">RPI</a><a href="/txt/RM2999.zip">Anterior</a> Ano 2099'
        self.assertEqual(find_latest_zip(html), "https://revistas.inpi.gov.br/txt/RM3001.zip")
        with self.assertRaises(RuntimeError):
            find_latest_zip("Última atualização: 2099")

    def test_parse_rpi_extracts_complementary_text_and_collisions(self):
        with tempfile.TemporaryDirectory() as temporary:
            xml_path = Path(temporary) / "RM2999.xml"
            xml_path.write_text(SAMPLE_XML, encoding="utf-8")
            portfolio = {
                "936917970": {"brand": "AURORA SUL", "classes": "35"},
                "930000888": {"brand": "PAIXAO", "classes": "41"},
            }
            report = parse_rpi(xml_path, portfolio)
            self.assertEqual(report["movements"][0]["complementaryText"], "Apresente procuração assinada pelo titular.")
            self.assertTrue(any(c["candidateNumber"] == "999000111" and c["risk"] == "Alto" for c in report["collisions"]))

    def test_inpi_index_store_searches_phonetics_csv_and_serves_http_with_auth_and_ai(self):
        with tempfile.TemporaryDirectory() as temporary:
            temp_dir = Path(temporary)
            xml_path = temp_dir / "RM2999.xml"
            xml_path.write_text(SAMPLE_XML, encoding="utf-8")
            csv_path = temp_dir / "dados-abertos.csv"
            csv_path.write_text("numero;marca;classes;titular\n910000001;SOLAR CAFE;43;CAFETERIA SOLAR\n", encoding="utf-8")

            store = InpiIndexStore(temp_dir / "index.db")
            ingested = store.ingest_rpi_xml(xml_path)
            self.assertEqual(ingested["rpi"], "2999")
            self.assertEqual(ingested["totalProcesses"], 2)
            self.assertEqual(store.ingest_open_data_csv(csv_path), 1)

            phonetic_hits = store.search(query="paixao", classes=["41"])
            self.assertTrue(any(item["number"] == "999000111" and item["risk"] == "Alto" for item in phonetic_hits))
            csv_hits = store.search(query="solar", classes=["43"])
            self.assertTrue(any(item["number"] == "910000001" for item in csv_hits))

            fallback_ai = analyze_findings_with_ai(
                {"rpi": "2999", "publicationDate": "2026-12-11", "movements": [{"severity": "critico", "brand": "AURORA SUL", "processNumber": "936917970", "dispatchCode": "IPAS136", "dispatchName": "Exigência", "nextAction": "Responder", "legalDeadline": "2027-02-09", "complementaryText": "Procuração"}], "collisions": []},
                config={"apiBase": "https://api.deepseek.com/chat/completions", "apiKey": ""},
            )
            self.assertTrue(fallback_ai["fallback"])
            self.assertIn("AURORA SUL", fallback_ai["summary"])

            captured_prompts = []

            class MockAiHandler(BaseHTTPRequestHandler):
                def log_message(self, *args):
                    return

                def do_POST(self):
                    length = int(self.headers.get("Content-Length", "0"))
                    captured_prompts.append(json.loads(self.rfile.read(length).decode("utf-8")))
                    resp = json.dumps({"choices": [{"message": {"content": "Resumo IA sintético aprovado"}}]}).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)

            ai_srv = ThreadingHTTPServer(("127.0.0.1", 0), MockAiHandler)
            ai_thread = threading.Thread(target=ai_srv.serve_forever, daemon=True)
            ai_thread.start()

            handler = inpi_server.create_handler(
                store,
                service_token="token-segredo",
                work_dir=temp_dir,
                ai_config={"apiBase": f"http://127.0.0.1:{ai_srv.server_port}/v1/chat/completions", "apiKey": "k", "model": "local-test"},
            )
            api_srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            api_thread = threading.Thread(target=api_srv.serve_forever, daemon=True)
            api_thread.start()
            try:
                base = f"http://127.0.0.1:{api_srv.server_port}"
                with urllib.request.urlopen(f"{base}/health") as res:
                    health = json.loads(res.read().decode("utf-8"))
                self.assertEqual(health["lastRpi"], "2999")
                self.assertTrue(health["authRequired"])

                with self.assertRaises(urllib.error.HTTPError) as readiness_error:
                    urllib.request.urlopen(f"{base}/ready")
                self.assertEqual(readiness_error.exception.code, 401)
                ready = urllib.request.Request(f"{base}/ready", headers={"Authorization": "Bearer token-segredo"})
                with urllib.request.urlopen(ready) as response:
                    self.assertTrue(json.load(response)["ok"])

                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(f"{base}/search?q=paixao")
                self.assertEqual(ctx.exception.code, 401)

                req = urllib.request.Request(f"{base}/search?q=paixao&classes=41", headers={"Authorization": "Bearer token-segredo"})
                with urllib.request.urlopen(req) as res:
                    search_data = json.loads(res.read().decode("utf-8"))
                self.assertEqual(search_data["results"][0]["number"], "999000111")

                analyze_req = urllib.request.Request(
                    f"{base}/portfolio/analyze",
                    data=json.dumps({"processes": [{"id": "p1", "number": "936917970", "brand": "AURORA SUL", "classes": "35"}, {"id": "p2", "number": "930000888", "brand": "PAIXAO", "classes": "41"}]}).encode("utf-8"),
                    headers={"Authorization": "Bearer token-segredo", "Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(analyze_req) as res:
                    analyzed = json.loads(res.read().decode("utf-8"))
                self.assertEqual(analyzed["matchedProcesses"], 1)
                self.assertEqual(analyzed["aiAnalysis"]["fallback"], False)
                self.assertIn("Resumo IA sintético aprovado", analyzed["aiAnalysis"]["summary"])
                self.assertEqual(len(captured_prompts), 1)
                self.assertIn("Apresente procuração assinada", captured_prompts[0]["messages"][1]["content"])
            finally:
                api_srv.shutdown()
                api_srv.server_close()
                ai_srv.shutdown()
                ai_srv.server_close()


if __name__ == "__main__":
    unittest.main()
