import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("tms_import", Path(__file__).with_name("tms-import.py"))
tms = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tms)


class TmsImportTests(unittest.TestCase):
    def values(self):
        return ["2025", "일반국도", "0101-000", "1", "A-B", "2", "경기", "시", "읍", "리", "상시", "1000", "37.5", "127"]

    def test_coordinate_order_and_identifier(self):
        result = tms.normalize_row(self.values(), 2025, 2)
        self.assertEqual(result["stationId"], "0101-000")
        self.assertEqual((result["latitude"], result["longitude"]), (37.5, 127))
        values = self.values()
        values[12:14] = ["127", "37.5"]
        with self.assertRaises(ValueError):
            tms.normalize_row(values, 2025, 2)

    def test_missing_zero_and_invalid_counts(self):
        for value, expected in [(None, None), ("", None), ("0", 0)]:
            values = self.values()
            values[11] = value
            self.assertEqual(tms.normalize_row(values, 2025, 2)["aadt"], expected)
        for value in ["-1", "NaN", "Infinity", "1.5"]:
            with self.assertRaises(ValueError):
                tms.integer(value)

    def test_year_and_motorway(self):
        with self.assertRaises(ValueError):
            tms.normalize_row(self.values(), 2024, 2)
        values = self.values()
        values[1] = "고속국도"
        self.assertIsNone(tms.normalize_row(values, 2025, 2))

    def test_duplicate_ids_are_quarantined_not_silently_selected(self):
        other = self.values()
        other[2] = "0102-001"
        rows = [(1, tms.HEADERS), (2, self.values()), (3, self.values()), (4, other)]
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "source"
            source.write_bytes(b"unchanged-source")
            with patch.object(tms, "coordinate_rows", return_value=iter(rows)):
                report = tms.convert(source, Path(folder), 2025)
            self.assertEqual(report["accepted"], 1)
            self.assertEqual(len(report["rejected"]), 2)
            self.assertEqual(source.read_bytes(), b"unchanged-source")

    def test_changed_headers_fail(self):
        with patch.object(tms, "coordinate_rows", return_value=iter([(1, ["bad"])])):
            with self.assertRaisesRegex(ValueError, "headers"):
                tms.convert(Path("unused"), Path("unused"), 2025)

    def test_actual_xlsx_xml_relationships_shared_and_inline_strings(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.xlsx"
            sheet = ET.Element(tms.NS + "worksheet")
            data = ET.SubElement(sheet, tms.NS + "sheetData")
            for number, values in [(1, tms.HEADERS), (2, self.values())]:
                row = ET.SubElement(data, tms.NS + "row", r=str(number))
                for index, value in enumerate(values):
                    cell = ET.SubElement(row, tms.NS + "c", r=f"{chr(65 + index)}{number}", t="inlineStr")
                    if number == 2 and index == 2:
                        cell.set("t", "s")
                        ET.SubElement(cell, tms.NS + "v").text = "0"
                    else:
                        ET.SubElement(ET.SubElement(cell, tms.NS + "is"), tms.NS + "t").text = value
            def write_source():
                with ZipFile(path, "w") as archive:
                    archive.writestr("xl/workbook.xml", f'<workbook xmlns="{tms.NS[1:-1]}" xmlns:r="{tms.RID[1:].split("}")[0]}"><sheets><sheet name="X,Y좌표" sheetId="9" r:id="coordinates"/></sheets></workbook>')
                    archive.writestr("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="coordinates" Target="worksheets/stations.xml"/></Relationships>')
                    archive.writestr("xl/sharedStrings.xml", f'<sst xmlns="{tms.NS[1:-1]}"><si><t>0101-000</t></si></sst>')
                    archive.writestr("xl/worksheets/stations.xml", ET.tostring(sheet))
            write_source()
            parsed = list(tms.coordinate_rows(path))
            self.assertEqual(parsed, [(1, tms.HEADERS), (2, self.values())])
            self.assertEqual(tms.convert(path, Path(directory), 2025)["accepted"], 1)
            # Cached numeric results of formulas must never be trusted as source observations.
            ET.SubElement(data[1][11], tms.NS + "f").text = "1+1"
            write_source()
            with self.assertRaisesRegex(ValueError, "formulas"):
                list(tms.coordinate_rows(path))


if __name__ == "__main__":
    unittest.main()
