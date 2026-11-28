from __future__ import annotations

import hashlib
import json
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Dict, List, Tuple

from .common import (
    Agency,
    Dataset,
    MODE_BITS,
    Pattern,
    Route,
    Stop,
    in_marmara_bbox,
    normalize_color,
)

OVERPASS_ENDPOINTS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)

# Kocaeli province approximate bounding box (south, west, north, east)
KOCAELI_BBOX = (40.55, 29.30, 41.20, 30.35)

# Fetch route relations and only their stop/platform nodes (omitting dense road ways for speed)
OVERPASS_QUERY = """
[out:json][timeout:30];
(
  relation["type"="route"]["route"~"^(bus|tram|ferry)$"]({s},{w},{n},{e});
)->.routes;
.routes out body;
node(r.routes);
out body qt;
""".strip()


def fetch_kocaeli_overpass(cache_dir: Path) -> Dict:
    cache_file = cache_dir / "kocaeli_osm_transit.json"
    if cache_file.exists() and cache_file.stat().st_size > 0:
        return json.loads(cache_file.read_text(encoding="utf-8"))

    s, w, n, e = KOCAELI_BBOX
    query = OVERPASS_QUERY.format(s=s, w=w, n=n, e=e)
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")

    last_err: Exception | None = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            req = urllib.request.Request(
                endpoint,
                data=body,
                headers={"User-Agent": "MarmaraOfflineTransitETL/1.0"},
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8")
                data = json.loads(raw)
                cache_dir.mkdir(parents=True, exist_ok=True)
                cache_file.write_text(raw, encoding="utf-8")
                return data
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Overpass API failed for Kocaeli: {last_err}")


def parse_overpass_transit(data: Dict, city: str = "kocaeli") -> Dataset:
    ds = Dataset()
    agency_id = "kocaeli_ulasimpark"
    ds.agencies[agency_id] = Agency(
        id=agency_id,
        name="Kocaeli Büyükşehir / UlaşımPark",
        city=city,
        url="https://www.kocaeli.bel.tr/",
    )

    elements = data.get("elements", [])
    nodes: Dict[int, Dict] = {}
    ways: Dict[int, Dict] = {}
    relations: List[Dict] = []

    for el in elements:
        t = el.get("type")
        if t == "node":
            nodes[el["id"]] = el
        elif t == "way":
            ways[el["id"]] = el
        elif t == "relation":
            relations.append(el)

    # Group relations by (ref, mode) so outbound/inbound become directions of one Route
    direction_counter: Dict[str, int] = {}

    for rel in relations:
        tags = rel.get("tags") or {}
        route_kind = (tags.get("route") or "bus").lower()
        mode = "tram" if route_kind == "tram" else ("ferry" if route_kind == "ferry" else "bus")

        ref = (tags.get("ref") or "").strip()
        name = (tags.get("name") or "").strip()
        if not ref and not name:
            continue
        short_name = ref or name[:16]
        long_name = name or f"Hat {short_name}"
        route_key = f"{mode}:{short_name}"
        route_id = f"kocaeli:{hashlib.sha1(route_key.encode('utf-8')).hexdigest()[:10]}"

        if route_id not in ds.routes:
            color, text_color = normalize_color(tags.get("colour") or tags.get("color") or "", mode)
            ds.routes[route_id] = Route(
                id=route_id,
                agency_id=agency_id,
                city=city,
                short_name=short_name,
                long_name=long_name,
                mode=mode,
                color=color,
                text_color=text_color,
            )

        # Collect ordered stop members and fallback way geometry
        stop_ids: List[str] = []
        shape_pts: List[Tuple[float, float]] = []

        for member in rel.get("members", []):
            mtype = member.get("type")
            role = (member.get("role") or "").lower()
            ref_id = member.get("ref")

            if mtype == "node" and ("stop" in role or "platform" in role or role == ""):
                node = nodes.get(ref_id)
                if not node:
                    continue
                lat, lon = float(node["lat"]), float(node["lon"])
                if not in_marmara_bbox(lat, lon):
                    continue
                ntags = node.get("tags") or {}
                # Only treat nodes explicitly tagged or with stop/platform role
                if "stop" in role or "platform" in role or ntags.get("highway") == "bus_stop" or ntags.get("railway") == "tram_stop" or ntags.get("public_transport") in {"platform", "stop_position"}:
                    sid = f"osm_n:{ref_id}"
                    if sid not in ds.stops:
                        ds.stops[sid] = Stop(
                            id=sid,
                            city=city,
                            name=ntags.get("name") or f"Durak {ref_id}",
                            lat=lat,
                            lon=lon,
                        )
                    ds.stops[sid].mode_mask |= MODE_BITS.get(mode, MODE_BITS["bus"])
                    if not stop_ids or stop_ids[-1] != sid:
                        stop_ids.append(sid)
            elif mtype == "way" and role in {"", "forward", "backward"}:
                way = ways.get(ref_id)
                if not way:
                    continue
                for nid in way.get("nodes", []):
                    nd = nodes.get(nid)
                    if nd:
                        shape_pts.append((float(nd["lat"]), float(nd["lon"])))

        if len(stop_ids) < 2:
            continue

        dir_idx = direction_counter.get(route_id, 0)
        direction_counter[route_id] = dir_idx + 1
        headsign = tags.get("to") or ds.stops[stop_ids[-1]].name
        if not shape_pts:
            shape_pts = [(ds.stops[sid].lat, ds.stops[sid].lon) for sid in stop_ids]
        else:
            step = max(1, len(shape_pts) // 200)
            shape_pts = shape_pts[::step]

        pid = f"{route_id}:osm:{rel['id']}"
        ds.patterns[pid] = Pattern(
            id=pid,
            route_id=route_id,
            direction_id=dir_idx % 2,
            headsign=headsign,
            stop_ids=stop_ids,
            shape_points=shape_pts,
        )

    # Prune routes with zero valid patterns
    active_routes = {p.route_id for p in ds.patterns.values()}
    ds.routes = {rid: r for rid, r in ds.routes.items() if rid in active_routes}
    return ds


def load_kocaeli_live(cache_dir: Path) -> Dataset:
    data = fetch_kocaeli_overpass(cache_dir)
    return parse_overpass_transit(data, city="kocaeli")
