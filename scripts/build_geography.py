"""Build the two display-only geographic layers from frozen NYC GeoJSON responses."""
import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "supplemental" / "geography"
MANIFEST = CACHE / "sources.json"
BOUNDARIES = "https://data.cityofnewyork.us/resource/gthc-hcne.geojson"
BUILDINGS = "https://data.cityofnewyork.us/resource/5zhs-2jue.geojson?" + urlencode({
    "$select": "the_geom,doitt_id,height_roof,feature_code",
    "$where": "within_box(the_geom,40.7425,-73.9920,40.7395,-73.9870) AND feature_code = 2100",
    "$order": "doitt_id", "$limit": "2000",
})
URLS = {"boroughs": BOUNDARIES, "flatiron": BUILDINGS}
KM = math.pi * 6371 / 180


def project(p):
    return [round((p[0] + 74) * KM * math.cos(math.radians(40.72)), 5),
            round((p[1] - 40.72) * KM, 5)]


def simplify(points, tolerance):
    """Iterative Douglas–Peucker with point-to-segment distance in local kilometres."""
    keep = {0, len(points) - 1}
    segments = [(0, len(points) - 1)]
    while segments:
        start, end = segments.pop()
        ax, ay = points[start]
        dx, dy = points[end][0] - ax, points[end][1] - ay
        length = dx * dx + dy * dy
        largest, split = tolerance ** 2, None
        for i in range(start + 1, end):
            x, y = points[i][0] - ax, points[i][1] - ay
            t = max(0, min(1, (x * dx + y * dy) / length)) if length else 0
            distance = (x - t * dx) ** 2 + (y - t * dy) ** 2
            if distance > largest:
                largest, split = distance, i
        if split is not None:
            keep.add(split)
            segments.extend([(start, split), (split, end)])
    return [points[i] for i in sorted(keep)]


def polygons(geometry, tolerance):
    parts = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        parts = [parts]
    elif geometry["type"] != "MultiPolygon":
        raise ValueError("Unsupported polygon geometry")
    result = []
    for polygon in parts:
        rings = []
        for i, ring in enumerate(polygon):
            points = [project(p) for p in ring]
            if tolerance:
                points = simplify(points, tolerance)
            if len(points) < 4:
                if i == 0:
                    break
                continue
            rings.append(points)
        if rings:
            result.append(rings)
    return result


def main(fetch):
    original = json.loads(MANIFEST.read_text(encoding="utf8")) if MANIFEST.exists() else {}
    sources, layers = {}, {}
    for key, url in URLS.items():
        path = CACHE / (key + ".geojson.gz")
        if fetch and not path.exists():
            with urlopen(Request(url, headers={"User-Agent": "NYC311-Course-Research/1.0"}), timeout=90) as response:
                raw = response.read()
            features = json.loads(raw)["features"]
            if not features:
                raise ValueError("Empty response")
            if key in original and hashlib.sha256(raw).hexdigest() != original[key]["sha256"]:
                raise ValueError("Official response has changed; use the archived input")
            CACHE.mkdir(parents=True, exist_ok=True)
            path.write_bytes(gzip.compress(raw, mtime=0))
        raw = gzip.decompress(path.read_bytes())
        digest = hashlib.sha256(raw).hexdigest()
        if key in original and digest != original[key]["sha256"]:
            raise ValueError(f"Invalid source hash for {key}")
        layers[key] = json.loads(raw)["features"]
        sources[key] = {"url": url, "sha256": digest, "rows": len(layers[key])}
    if len(layers["boroughs"]) != 5 or not 0 < len(layers["flatiron"]) < 2000:
        raise ValueError("Incomplete or truncated layer")
    land = sorted(({"borough": f["properties"]["boroname"].upper(),
                    "polygons": polygons(f["geometry"], .045)} for f in layers["boroughs"]),
                  key=lambda f: f["borough"])
    buildings = []
    for f in layers["flatiron"]:
        h = float(f["properties"].get("height_roof") or 0)
        if h > 0 and math.isfinite(h):
            buildings.append({"id": str(f["properties"]["doitt_id"]), "h": round(h * .3048, 3),
                              "polygons": polygons(f["geometry"], 0)})
    if not buildings or any(not unit["polygons"] for unit in land + buildings):
        raise ValueError("Invalid geometry")
    result = {"land": land, "buildings": buildings, "reference": "Flatiron",
              "sourceBuildings": len(layers["flatiron"]), "missingHeight": len(layers["flatiron"]) - len(buildings)}
    (ROOT / "data/processed/geography.json").write_text(json.dumps(result, separators=(",", ":")), encoding="utf8")
    MANIFEST.write_text(json.dumps(sources, indent=2) + "\n", encoding="utf8")
    print("Boroughs:", len(land), "buildings:", len(buildings), "missing roof height:", result["missingHeight"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Fetch only missing source archives")
    main(parser.parse_args().fetch)
