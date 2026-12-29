"""Download raw inputs in parallel into data/raw. Existing files are reused unless refresh."""
import json
import subprocess
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor

import requests

from config import (CONTEXT, EAST, GTFS_URL, NORTH, OVERPASS, OVERTURE_RELEASE, RAW, SOUTH, WEST)

UA = {"User-Agent": "osm-scene-builder/1.0"}


def _overpass(name, body):
    path = RAW / f"{name}.json"
    query = f"[out:json][timeout:120];({body});out geom;"
    err = None
    for attempt in range(2):
        for host in OVERPASS:
            try:
                r = requests.post(host, data={"data": query}, headers=UA, timeout=150)
                r.raise_for_status()
                doc = r.json()
                if doc.get("remark") or not doc["elements"]:
                    raise RuntimeError(f"incomplete response: {doc.get('remark')}")
                path.write_text(json.dumps(doc), encoding="utf-8")
                return
            except Exception as e:  # try the next mirror
                err = e
                print(f"  {name}: {host} failed ({e})")
        time.sleep(10)
    raise SystemExit(f"Overpass failed for {name}: {err}")


def _osm_buildings():
    b = f"({SOUTH},{WEST},{NORTH},{EAST})"
    _overpass("osm_buildings", "".join(
        f'{t}["{k}"]{b};' for t in ("way", "relation") for k in ("building", "building:part")))


def _osm_base():
    b = f"({SOUTH},{WEST},{NORTH},{EAST})"
    w, s, e, n = CONTEXT
    c = f"({s},{w},{n},{e})"
    green = '["leisure"~"^(park|garden|golf_course|nature_reserve)$"]'
    grass = '["landuse"~"^(grass|recreation_ground|cemetery)$"]'
    _overpass("osm_base", (
        f'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|busway)(_link)?$"]{b};'
        f'way["highway"~"^(motorway|trunk|primary|secondary)(_link)?$"]{c};'
        f'way["railway"~"^(rail|light_rail)$"]{b};'
        f'way["natural"="water"]{c};relation["natural"="water"]{c};'
        f'way{green}{b};relation{green}{b};way{grass}{b};'
        f'way["man_made"="bridge"]["name"="Tower Bridge"]{b};'))


def _overture():
    # Written to a temporary name first so an interrupted download is never mistaken for a full one.
    tmp = RAW / "overture_buildings.part.parquet"
    exe = "import sys; from overturemaps.cli import cli; sys.exit(cli())"
    args = ["download", f"--bbox={WEST},{SOUTH},{EAST},{NORTH}", "-f", "geoparquet",
            "--type=building", "-r", OVERTURE_RELEASE, "-o", str(tmp)]
    for attempt in range(3):
        r = subprocess.run([sys.executable, "-c", exe, *args], capture_output=True, text=True)
        if r.returncode == 0 and tmp.exists():
            tmp.replace(RAW / "overture_buildings.parquet")
            return
        print(f"  overture: attempt {attempt + 1} failed: {r.stderr.strip().splitlines()[-1:]}")
        time.sleep(15)
    raise SystemExit("Overture download failed")


def _gtfs():
    r = requests.get(GTFS_URL, headers=UA, timeout=120)
    r.raise_for_status()
    path = RAW / "google_transit.zip"
    path.write_bytes(r.content)
    zipfile.ZipFile(path).testzip()


def fetch(refresh=False):
    RAW.mkdir(parents=True, exist_ok=True)
    jobs = {"osm_buildings.json": _osm_buildings, "osm_base.json": _osm_base,
            "overture_buildings.parquet": _overture, "google_transit.zip": _gtfs}

    def go(item):
        name, fn = item
        if (RAW / name).exists() and not refresh:
            print(f"  cached      {name}")
            return
        t = time.time()
        fn()
        print(f"  downloaded  {name}  {(RAW / name).stat().st_size / 1e6:.1f} MB in {time.time() - t:.0f}s")

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(go, jobs.items()))
