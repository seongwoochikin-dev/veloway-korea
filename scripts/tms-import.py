"""Read the TMS coordinate sheet without changing the source workbook.

Only published station AADT is imported. Hourly/class codes are deliberately
not interpreted here. Uses the Python standard library, no Excel runtime.
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import posixpath
import xml.etree.ElementTree as ET
from zipfile import ZipFile

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
ROAD_TYPES = {"일반국도", "지방도", "국가지원지방도"}
HEADERS = ["연도", "도로종류", "지점번호", "호선", "구간", "차로", "도/시", "시/군", "읍/면", "동/리", "구분", "AADT", "XCODE", "YCODE"]


def coordinate_rows(path):
    with ZipFile(path) as archive:
        strings = ["".join(s.itertext()) for s in ET.fromstring(archive.read("xl/sharedStrings.xml"))]
        sheets = ET.fromstring(archive.read("xl/workbook.xml")).find(NS + "sheets")
        sheet = next(s for s in sheets if s.attrib["name"] == "X,Y좌표")
        rels = {r.attrib["Id"]: r.attrib["Target"] for r in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))}
        target = rels[sheet.attrib[RID]]
        member = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
        with archive.open(member) as stream:
            for _, element in ET.iterparse(stream, events=("end",)):
                if element.tag != NS + "row":
                    continue
                values = {}
                for cell in element.findall(NS + "c"):
                    if cell.find(NS + "f") is not None:
                        raise ValueError("Coordinate sheet contains formulas; cached values are not accepted")
                    value = cell.findtext(NS + "v")
                    if cell.attrib.get("t") == "s" and value is not None:
                        value = strings[int(value)]
                    elif cell.attrib.get("t") == "inlineStr":
                        value = "".join(cell.find(NS + "is").itertext())
                    column = "".join(c for c in cell.attrib["r"] if c.isalpha())
                    values[column] = value
                yield int(element.attrib["r"]), [values.get(chr(65 + index)) for index in range(14)]
                element.clear()


def integer(value):
    if value is None or str(value).strip() == "":
        return None
    number = float(value)
    if not math.isfinite(number) or number < 0 or not number.is_integer():
        raise ValueError("Invalid nonnegative integer")
    return int(number)


def normalize_row(values, year, row):
    if integer(values[0]) != year:
        raise ValueError("year_mismatch")
    road_type = values[1]
    if road_type == "고속국도":
        return None
    if road_type not in ROAD_TYPES:
        raise ValueError("unknown_road_type")
    station_id = str(values[2] or "").strip()
    if not station_id:
        raise ValueError("missing_station_id")
    # This specific source's XCODE is latitude and YCODE is longitude.
    # Fail closed for reversed/out-of-region coordinates; do not guess or swap.
    latitude, longitude = float(values[12]), float(values[13])
    if not (33 <= latitude <= 39.5 and 124 <= longitude <= 132):
        raise ValueError("invalid_coordinate_order_or_range")
    return {
        "id": f"{year}:{road_type}:{station_id}", "stationId": station_id,
        "roadType": road_type, "routeNumber": str(values[3] or ""),
        "section": str(values[4] or ""), "laneCount": integer(values[5]),
        "address": " ".join(str(v) for v in values[6:10] if v),
        "surveyType": str(values[10] or ""), "aadt": integer(values[11]),
        "latitude": latitude, "longitude": longitude, "sourceRow": row,
    }


def convert(path, output, year):
    rows = iter(coordinate_rows(path))
    if next(rows)[1] != HEADERS:
        raise ValueError("Unexpected TMS coordinate sheet headers")
    stations, rejected, excluded = [], [], 0
    for row, values in rows:
        if all(v is None for v in values):
            continue
        try:
            station = normalize_row(values, year, row)
            if station is None:
                excluded += 1
            else:
                stations.append(station)
        except (ValueError, TypeError) as error:
            rejected.append({"sourceRow": row, "reason": str(error)})
    counts = Counter(s["id"] for s in stations)
    duplicates = {key for key, count in counts.items() if count > 1}
    # No first-match wins: ambiguous identifiers are quarantined in full.
    for station in stations:
        if station["id"] in duplicates:
            rejected.append({"sourceRow": station["sourceRow"], "reason": "duplicate_station_id"})
    stations = [s for s in stations if s["id"] not in duplicates]
    if not stations:
        raise ValueError("No valid stations remain")
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    dataset = {
        "schemaVersion": 1, "year": year, "source": "TMS",
        "sourceSha256": digest, "generatedAt": datetime.now(timezone.utc).isoformat(),
        "coordinateMapping": "XCODE=latitude,YCODE=longitude",
        "metric": "AADT", "unit": "vehicles/day", "scope": "station_total",
        "stations": stations,
    }
    report = {
        "year": year, "sourceSha256": digest, "accepted": len(stations),
        "byRoadType": dict(Counter(s["roadType"] for s in stations)),
        "excludedMotorwayRows": excluded, "rejected": rejected,
        "missingAadt": sum(s["aadt"] is None for s in stations),
        "zeroAadt": sum(s["aadt"] == 0 for s in stations),
        "duplicateIds": sorted(duplicates),
        "limitations": ["Historical station totals, not current route traffic", "No speed data", "Road association not verified"],
    }
    output.mkdir(parents=True, exist_ok=True)
    for name, content in [("stations.json", dataset), ("quality-report.json", report)]:
        temporary = output / (name + ".tmp")
        temporary.write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(output / name)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--year", type=int, required=True)
    args = parser.parse_args()
    print(json.dumps(convert(args.input, args.output_dir, args.year), ensure_ascii=False, indent=2))
