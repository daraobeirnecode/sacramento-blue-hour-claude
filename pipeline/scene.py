"""OSM + Overture -> projected, clipped, repaired scene geometry."""
import collections
import json
import re

import geopandas as gpd
import numpy as np
from pyproj import Transformer
from shapely import make_valid
from shapely.geometry import LineString, MultiPolygon, Polygon, box
from shapely.ops import polygonize, transform, unary_union
from shapely.strtree import STRtree

from config import (CONTEXT, CRS, DEFAULT_M, EAST, LEVEL_M, NORTH, RAW, SOUTH, WEST)

_fwd = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
_inv = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)
_cx, _cy = _fwd.transform((WEST + EAST) / 2, (SOUTH + NORTH) / 2)
ORIGIN = (round(_cx), round(_cy))


def project(geom):
    """WGS84 -> UTM 10N metres relative to the local origin (x east, y north)."""
    def f(x, y):
        e, n = _fwd.transform(x, y)
        return np.asarray(e) - ORIGIN[0], np.asarray(n) - ORIGIN[1]
    return transform(f, geom)


def unproject(x, y):
    return _inv.transform(x + ORIGIN[0], y + ORIGIN[1])


AREA = project(box(WEST, SOUTH, EAST, NORTH).segmentize(0.002))
CONTEXT_AREA = project(box(*CONTEXT).segmentize(0.01))


def load(name):
    return json.loads((RAW / f"{name}.json").read_text(encoding="utf-8"))


def polys(geom):
    """Every polygon inside any geometry."""
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [p for g in getattr(geom, "geoms", []) for p in polys(g)]


def _line(geometry):
    return [(p["lon"], p["lat"]) for p in geometry if p]


def osm_polygon(el):
    """Repaired WGS84 (multi)polygon for a closed way or multipolygon relation, else None.
    Second value: whether a repair was needed."""
    if el["type"] == "way":
        c = _line(el.get("geometry", []))
        if len(c) < 4 or c[0] != c[-1]:
            return None, False
        g = Polygon(c)
    else:
        rings = {"outer": [], "inner": []}
        for m in el.get("members", []):
            if m["type"] == "way" and len(m.get("geometry", [])) > 1:
                rings.setdefault(m["role"] or "outer", []).append(LineString(_line(m["geometry"])))
        outer = unary_union(list(polygonize(unary_union(rings["outer"])))) if rings["outer"] else None
        if outer is None or outer.is_empty:
            return None, False
        g = outer.difference(unary_union(list(polygonize(unary_union(rings["inner"]))))) if rings["inner"] else outer
    repaired = not g.is_valid
    if repaired:
        g = make_valid(g)
    p = polys(g)
    return (MultiPolygon(p) if p else None), repaired


def number(v):
    """Metres (or a level count) from an OSM tag. Handles '12', '12 m' and feet."""
    m = re.fullmatch(r"\s*([\d.]+)\s*(m|ft|')?\s*", str(v or ""))
    if not m:
        return None
    try:
        x = float(m[1]) * (0.3048 if m[2] in ("ft", "'") else 1)
    except ValueError:
        return None
    return x if x > 0 else None


def flat(poly):
    """[[x,y,x,y,...] outer, hole, ...] in decimetres, unclosed rings."""
    return [[int(round(v * 10)) for xy in r.coords[:-1] for v in xy]
            for r in (poly.exterior, *poly.interiors)]


# ---------------------------------------------------------------- buildings

def buildings():
    doc = load("osm_buildings")
    info = collections.Counter()
    blds, parts = [], []
    for el in doc["elements"]:
        t = el.get("tags", {})
        g, repaired = osm_polygon(el)
        if g is None:
            info["skipped_no_polygon"] += 1
            continue
        g = project(g)
        if repaired:
            info["repaired"] += 1
            g = make_valid(g)
        rec = {"id": f"{el['type'][0]}{el['id']}", "tags": t, "geom": g}
        if t.get("building", "no") != "no":
            if AREA.contains(g.centroid):
                blds.append(rec)
            else:
                info["outside_area"] += 1
        elif t.get("building:part", "no") != "no":
            parts.append(rec)

    # Overture: same OSM id first, otherwise the footprint covering most of the building.
    ov = gpd.read_parquet(RAW / "overture_buildings.parquet").to_crs(CRS)
    ov["geometry"] = ov.geometry.translate(-ORIGIN[0], -ORIGIN[1]).make_valid()
    by_osm = {}
    for i, src in enumerate(ov.sources):
        for s in src:
            if s["dataset"] == "OpenStreetMap" and s.get("record_id"):
                by_osm[s["record_id"].split("@")[0]] = i
    ov_geom, tree = ov.geometry.values, STRtree(ov.geometry.values)
    ov_h, ov_f = ov.height.to_numpy(float), ov.num_floors.to_numpy(float)

    def overture_match(b):
        if b["id"] in by_osm:
            return by_osm[b["id"]], "id"
        best, share = None, 0.5
        for i in tree.query(b["geom"]):
            inter = b["geom"].intersection(ov_geom[i]).area
            s = min(inter / b["geom"].area, inter / ov_geom[i].area)
            if s > share:
                best, share = i, s
        return best, "overlap" if best is not None else "none"

    for b in blds:
        i, how = overture_match(b)
        info[f"overture_match_{how}"] += 1
        t = b["tags"]
        h, lv = number(t.get("height")), number(t.get("building:levels"))
        oh = ov_h[i] if i is not None and ov_h[i] > 0 else None
        of = ov_f[i] if i is not None and ov_f[i] > 0 else None
        # The height rule: measured height -> levels x 3.2 m -> fixed default.
        b["h"], b["method"] = (
            (h, "osm_height") if h else (oh, "overture_height") if oh else
            (lv * LEVEL_M, "osm_levels") if lv else (of * LEVEL_M, "overture_floors") if of else
            (DEFAULT_M, "default"))
        if b["method"] == "overture_height":
            src = [s["dataset"] for s in ov.sources.iloc[i] if s["property"] == "/properties/height"]
            info["overture_height_from " + (src[0] if src else ov.sources.iloc[i][0]["dataset"])] += 1
            if lv and lv * LEVEL_M > 1.5 * b["h"]:
                info["overture_height_well_below_osm_levels"] += 1

    # Where OSM maps 3D parts, draw those instead of one box. Counts stay per building.
    ptree = STRtree([p["geom"] for p in parts])
    prims, used = [], set()
    for bi, b in enumerate(blds):
        if b["tags"].get("man_made") == "tower" and b["tags"].get("building") == "tower" \
                and b["id"] in ("w437915839", "w437915856"):
            continue  # Tower Bridge towers: drawn as open portals, see tower_bridge()
        mine = [k for k in ptree.query(b["geom"]) if k not in used
                and parts[k]["geom"].intersection(b["geom"]).area > 0.6 * parts[k]["geom"].area]
        solids = []
        for k in mine:
            t = parts[k]["tags"]
            lv = number(t.get("building:levels"))
            top = number(t.get("height")) or (lv * LEVEL_M if lv else b["h"])
            low = number(t.get("min_height")) or 0
            if top > low:
                solids.append((parts[k]["geom"], low, top, t.get("roof:shape") == "dome"))
                used.add(k)
        if solids:
            ground = unary_union([s[0] for s in solids if s[1] == 0] or [Polygon()])
            rest = b["geom"].difference(ground.buffer(0.3)).buffer(-0.5).buffer(0.5)
            if rest.area > 0.05 * b["geom"].area:
                lows = [s[2] for s in solids if s[1] == 0]
                solids.append((rest, 0, min([b["h"], *lows]), False))
            info["buildings_drawn_from_parts"] += 1
        else:
            solids = [(b["geom"], 0, b["h"], False)]
        for g, low, top, dome in solids:
            for p in polys(g.simplify(0.15)):
                if p.area > 1:
                    prims.append([int(round(low * 10)), int(round(top * 10)), int(dome), bi, flat(p)])
    info["osm_parts_used"] = len(used)
    return blds, prims, info, doc["osm3s"]["timestamp_osm_base"]


def height_table(blds):
    n = collections.Counter(b["method"] for b in blds)
    order = ["osm_height", "overture_height", "osm_levels", "overture_floors", "default"]
    return {m: {"count": n[m], "share_pct": round(100 * n[m] / len(blds), 2)} for m in order}


# ---------------------------------------------------------------- base map

WIDTH = {"motorway": 22, "trunk": 18, "primary": 16, "secondary": 14, "tertiary": 12,
         "residential": 9, "unclassified": 9, "living_street": 7, "busway": 8}
RANK = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 1, "tertiary": 2}


def base():
    doc = load("osm_base")
    water, parks, roads, rails = [], [], [], []
    counts = collections.Counter()
    bridge = None
    for el in doc["elements"]:
        t = el.get("tags", {})
        if "highway" in t or "railway" in t:
            c = _line(el["geometry"])
            if len(c) < 2 or t.get("tunnel") == "yes" or t.get("area") == "yes":
                continue
            line = project(LineString(c))
            if "railway" in t:
                g = line.intersection(AREA)
                out, kind = rails, int(t["railway"] == "light_rail")
                counts["rail_ways"] += 1
            else:
                kind = t["highway"]
                link = kind.endswith("_link")
                kind = kind.removesuffix("_link")
                major = RANK.get(kind, 3) <= 1
                g = line.intersection(CONTEXT_AREA if major else AREA)
                kind = [RANK.get(kind, 3), 8 if link else WIDTH[kind]]
                out = roads
                if line.intersects(AREA):
                    counts["road_ways_in_area"] += 1
                    counts["road_km_in_area"] += line.intersection(AREA).length / 1000
                else:
                    counts["road_ways_context"] += 1
            for ln in getattr(g, "geoms", [g]):
                if ln.geom_type == "LineString" and ln.length > 1:
                    pts = [int(round(v * 10)) for xy in ln.simplify(0.4).coords for v in xy]
                    out.append([kind, pts] if isinstance(kind, int) else [*kind, pts])
        elif t.get("man_made") == "bridge":
            bridge = project(osm_polygon(el)[0])
        else:
            g, _ = osm_polygon(el)
            if g is None:
                continue
            g = make_valid(project(g))
            if t.get("natural") == "water":
                g = g.intersection(CONTEXT_AREA)
                if g.area > 1500:
                    water.append(g)
                    counts["water_polygons"] += 1
            else:
                g = g.intersection(AREA)
                if g.area > 300:
                    parks.append(g)
                    counts["green_polygons"] += 1
    w = unary_union(water).buffer(1).buffer(-1).simplify(0.8)
    p = unary_union(parks).difference(w).simplify(0.5)
    counts["road_km_in_area"] = round(counts["road_km_in_area"], 1)
    out = {"water": [flat(q) for q in polys(w) if q.area > 1500],
           "parks": [flat(q) for q in polys(p) if q.area > 100], "roads": roads, "rails": rails}
    return out, bridge, w, counts


def landmarks(blds, bridge):
    """Label anchors: centroids of the actual OSM features, never typed-in positions."""
    byid = {b["id"]: b for b in blds}
    capitol, arena = byid["r20084"], byid["w313991370"]
    towers = [byid["w437915839"], byid["w437915856"]]
    dome = next(p for el in load("osm_buildings")["elements"] if el["id"] == 457738151
                for p in [project(osm_polygon(el)[0])])
    out = []
    for name, osm, geom, inside, top in [
        ("Tower Bridge", "way/646981661", bridge, bridge.convex_hull, max(t["h"] for t in towers)),
        ("Golden 1 Center", "way/313991370", arena["geom"], arena["geom"].convex_hull, arena["h"]),
        ("State Capitol", "relation/20084 (dome way/457738151)", dome, capitol["geom"].convex_hull, capitol["h"]),
    ]:
        c = geom.centroid
        lon, lat = unproject(c.x, c.y)
        e, n = _fwd.transform(lon, lat)  # round trip back to scene coordinates
        err = float(np.hypot(e - ORIGIN[0] - c.x, n - ORIGIN[1] - c.y))
        if err > 0.01 or not inside.contains(c):
            raise SystemExit(f"landmark check failed: {name}")
        out.append({"name": name, "osm": osm, "lon": round(lon, 6), "lat": round(lat, 6),
                    "x": round(c.x, 1), "y": round(c.y, 1), "top_m": round(top, 1)})
    rects = []
    for t in towers:
        r = t["geom"].minimum_rotated_rectangle
        rects.append({"h": t["h"], "ring": flat(r)[0]})
    return out, {"deck": [flat(p) for p in polys(bridge)], "towers": rects}
