import unittest
import tempfile
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from baixar_rpi import find_latest_zip
from monitorar_rpi import parse_rpi, parse_date

class MonitorTests(unittest.TestCase):
    def test_sample_tracks_three_movements_with_provenance(self):
        portfolio = {number: {"brand": "Sintética"} for number in ("927845610", "927701482", "925221094")}
        report = parse_rpi(Path("amostras/RM-DEMO.xml"), portfolio)
        self.assertEqual(report["matchedProcesses"], 3)
        self.assertEqual(len(report["movements"]), 3)
        self.assertEqual(len(report["sourceSha256"]), 64)
        self.assertEqual(report["publicationDate"], "2026-06-02")
    def test_dates_are_required_instead_of_using_today(self):
        with self.assertRaises(ValueError): parse_date(None)
        with tempfile.TemporaryDirectory() as temporary:
            file = Path(temporary) / "invalid.xml"
            file.write_text('<revista numero="123"><processo numero="1"/></revista>')
            with self.assertRaises(ValueError): parse_rpi(file, {})
    def test_latest_edition_uses_rpi_links_instead_of_years(self):
        html = '<a href="/txt/RM3001.zip">RPI</a><a href="/txt/RM2999.zip">Anterior</a> Ano 2099'
        self.assertEqual(find_latest_zip(html), 'https://revistas.inpi.gov.br/txt/RM3001.zip')
        with self.assertRaises(RuntimeError): find_latest_zip('Última atualização: 2099')

if __name__ == '__main__': unittest.main()
