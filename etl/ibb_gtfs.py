from __future__ import annotations

import hashlib
import json
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from .common import (
    Agency,
    Dataset,
    MODE_BITS,
    Pattern,
    Route,
    Stop,
    classify_gtfs_mode,
    in_marmara_bbox,
    iter_csv_auto,
    normalize_color,
    parse_coord,
)

CKAN_BASE = "https://data.ibb.gov.tr/api/3/action/package_show?id="
IBB_PACKAGES = ("iett-gtfs-verisi", "public-transport-gtfs-data")
REQUIRED_FILES = ("agency", "stops", "routes", "trips", "stop_times")


def _download_file(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "MarmaraOfflineTransitETL/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, dest.open("wb") as out:
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            out.write(chunk)
    return dest


def fetch_ibb_package_files(package_id: str, cache_dir: Path) -> Dict[str, Path]:
    """Downloads GTFS CSV/ZIP resources for an IBB CKAN dataset."""
    pkg_dir = cache_dir / package_id
    pkg_dir.mkdir(parents=True, exist_ok=True)

    meta_url = f"{CKAN_BASE}{package_id}"
    req = urllib.request.Request(meta_url, headers={"User-Agent": "MarmaraOfflineTransitETL/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    resources = payload["result"]["resources"]
    chosen: Dict[str, Tuple[str, str]] = {}
    for res in resources:
        name = (res.get("name") or "").strip().lower()
        fmt = (res.get("format") or "").strip().upper()
        url = res.get("url") or ""
        if not url:
            continue
        # Prefer ZIP for huge stop_times if available, else CSV
        if name in REQUIRED_FILES or name == "shapes":
            if name not in chosen or fmt == "ZIP":
                chosen[name] = (url, fmt)

    local_files: Dict[str, Path] = {}
    for name, (url, fmt) in chosen.items():
        ext = "zip" if fmt == "ZIP" or url.lower().endswith(".zip") else "csv"
        raw_path = _download_file(url, pkg_dir / f"{name}.{ext}")
        if ext == "zip":
            csv_path = pkg_dir / f"{name}.csv"
            if not csv_path.exists():
                with zipfile.ZipFile(raw_path, "r") as zf:
                    csv_members = [m for m in zf.namelist() if m.lower().endswith(".csv") or m.lower().endswith(".txt")]
                    if csv_members:
                        with zf.open(csv_members[0]) as src, csv_path.open("wb") as dst:
                            while True:
                                buf = src.read(1024 * 256)
                                if not buf:
                                    break
                                dst.write(buf)
            local_files[name] = csv_path
        else:
            local_files[name] = raw_path
    return local_files


def parse_gtfs_directory(
    files: Dict[str, Path],
    prefix: str,
    city: str = "istanbul",
    max_patterns_per_dir: int = 2,
) -> Dataset:
    """
    Parses a GTFS directory into canonical transit patterns (without storing schedules).
    Streams trips & stop_times to keep memory bounded even on full IETT feeds.
    """
    ds = Dataset()

    # 1. Agencies
    agency_names: Dict[str, str] = {}
    if "agency" in files:
        for row in iter_csv_auto(files["agency"]):
            raw_id = row.get("agency_id") or "default"
            aid = f"{prefix}:{raw_id}"
            name = row.get("agency_name") or prefix.upper()
            agency_names[raw_id] = name
            ds.agencies[aid] = Agency(
                id=aid,
                name=name,
                city=city,
                url=row.get("agency_url", ""),
            )

    # 2. Stops
    valid_stops: Dict[str, Stop] = {}
    for row in iter_csv_auto(files["stops"]):
        raw_sid = row.get("stop_id")
        if not raw_sid:
            continue
        lat = parse_coord(row.get("stop_lat", ""))
        lon = parse_coord(row.get("stop_lon", ""))
        if lat is None or lon is None:
            continue
        if not in_marmara_bbox(lat, lon):
            continue
        sid = f"{prefix}:{raw_sid}"
        parent = row.get("parent_station")
        valid_stops[raw_sid] = Stop(
            id=sid,
            city=city,
            name=row.get("stop_name") or f"Durak {raw_sid}",
            lat=lat,
            lon=lon,
            parent_station=f"{prefix}:{parent}" if parent else None,
        )

    # 3. Routes (group IETT route sub-variants sharing the same short_name + mode)
    route_meta: Dict[str, Route] = {}
    canonical_routes: Dict[Tuple[str, str, str], Route] = {}
    for row in iter_csv_auto(files["routes"]):
        raw_rid = row.get("route_id")
        if not raw_rid:
            continue
        raw_aid = row.get("agency_id") or next(iter(agency_names), "default")
        ag_name = agency_names.get(raw_aid, prefix.upper())
        short_name = row.get("route_short_name") or raw_rid
        long_name = row.get("route_long_name") or short_name
        mode = classify_gtfs_mode(row.get("route_type", ""), short_name, long_name, ag_name)
        color, text_color = normalize_color(row.get("route_color", ""), mode)

        group_key = (raw_aid, short_name, mode)
        if group_key in canonical_routes:
            route_meta[raw_rid] = canonical_routes[group_key]
            continue

        canon_key = hashlib.sha1(f"{prefix}:{raw_aid}:{short_name}:{mode}".encode("utf-8")).hexdigest()[:10]
        rid = f"{prefix}:{canon_key}" if prefix == "ibb_iett" else f"{prefix}:{raw_rid}"
        route = Route(
            id=rid,
            agency_id=f"{prefix}:{raw_aid}",
            city=city,
            short_name=short_name,
            long_name=long_name,
            mode=mode,
            color=color,
            text_color=text_color,
        )
        canonical_routes[group_key] = route
        route_meta[raw_rid] = route

    # 4. Trips -> map trip_id -> (canonical_route_id, direction_id, headsign, shape_id)
    routes_by_id: Dict[str, Route] = {r.id: r for r in canonical_routes.values()}
    trip_info: Dict[str, Tuple[str, int, str, str]] = {}
    for row in iter_csv_auto(files["trips"]):
        tid = row.get("trip_id")
        raw_rid = row.get("route_id")
        if not tid or raw_rid not in route_meta:
            continue
        route = route_meta[raw_rid]
        try:
            dir_id = int(row.get("direction_id") or 0)
        except ValueError:
            dir_id = 0
        headsign = row.get("trip_headsign") or route.long_name
        shape_id = row.get("shape_id") or ""
        trip_info[tid] = (route.id, dir_id, headsign, shape_id)

    # 5. Stop times -> build per-trip ordered stop lists
    trip_stops: Dict[str, List[Tuple[int, str]]] = defaultdict(list)
    for row in iter_csv_auto(files["stop_times"]):
        tid = row.get("trip_id")
        raw_sid = row.get("stop_id")
        if tid not in trip_info or raw_sid not in valid_stops:
            continue
        try:
            seq = int(row.get("stop_sequence") or 0)
        except ValueError:
            continue
        trip_stops[tid].append((seq, raw_sid))

    # 6. Deduplicate canonical stop sequences per (canonical_route_id, direction_id)
    # Count frequency of each exact stop sequence so the main operating patterns win.
    seq_counts: Dict[Tuple[str, int], Counter] = defaultdict(Counter)
    seq_sample_meta: Dict[Tuple[str, int, Tuple[str, ...]], Tuple[str, str]] = {}

    for tid, seq_items in trip_stops.items():
        if len(seq_items) < 2:
            continue
        seq_items.sort(key=lambda x: x[0])
        ordered_raw_sids = tuple(s for _, s in seq_items)
        canon_rid, dir_id, headsign, shape_id = trip_info[tid]
        key = (canon_rid, dir_id)
        seq_counts[key][ordered_raw_sids] += 1
        meta_key = (canon_rid, dir_id, ordered_raw_sids)
        if meta_key not in seq_sample_meta or (shape_id and not seq_sample_meta[meta_key][1]):
            seq_sample_meta[meta_key] = (headsign, shape_id)

    needed_shapes: set[str] = set()
    chosen_patterns: List[Tuple[str, int, Tuple[str, ...], str, str]] = []
    for (canon_rid, dir_id), counter in seq_counts.items():
        for ordered_raw_sids, _ in counter.most_common(max_patterns_per_dir):
            headsign, shape_id = seq_sample_meta[(canon_rid, dir_id, ordered_raw_sids)]
            chosen_patterns.append((canon_rid, dir_id, ordered_raw_sids, headsign, shape_id))
            if shape_id:
                needed_shapes.add(shape_id)

    # 7. Optional shapes
    shape_points: Dict[str, List[Tuple[int, float, float]]] = defaultdict(list)
    if "shapes" in files and needed_shapes:
        for row in iter_csv_auto(files["shapes"]):
            sh_id = row.get("shape_id")
            if sh_id not in needed_shapes:
                continue
            try:
                seq = int(row.get("shape_pt_sequence") or 0)
                lat = float(row.get("shape_pt_lat") or "")
                lon = float(row.get("shape_pt_lon") or "")
            except ValueError:
                continue
            shape_points[sh_id].append((seq, lat, lon))

    # 8. Materialize final stops, routes, patterns
    for canon_rid, dir_id, ordered_raw_sids, headsign, shape_id in chosen_patterns:
        route = routes_by_id[canon_rid]
        ds.routes[route.id] = route
        mode_bit = MODE_BITS.get(route.mode, MODE_BITS["bus"])

        prefixed_sids: List[str] = []
        for raw_sid in ordered_raw_sids:
            stop = valid_stops[raw_sid]
            stop.mode_mask |= mode_bit
            ds.stops[stop.id] = stop
            prefixed_sids.append(stop.id)

        pts: List[Tuple[float, float]]
        if shape_id and shape_id in shape_points:
            raw_pts = sorted(shape_points[shape_id], key=lambda x: x[0])
            # Downsample very dense shapes (~keep every Nth point up to 250 pts)
            step = max(1, len(raw_pts) // 250)
            pts = [(lat, lon) for _, lat, lon in raw_pts[::step]]
            if raw_pts and pts[-1] != (raw_pts[-1][1], raw_pts[-1][2]):
                pts.append((raw_pts[-1][1], raw_pts[-1][2]))
        else:
            pts = [(ds.stops[sid].lat, ds.stops[sid].lon) for sid in prefixed_sids]

        digest = hashlib.sha1(",".join(ordered_raw_sids).encode("utf-8")).hexdigest()[:8]
        pid = f"{route.id}:d{dir_id}:{digest}"
        ds.patterns[pid] = Pattern(
            id=pid,
            route_id=route.id,
            direction_id=dir_id,
            headsign=headsign or route.long_name,
            stop_ids=prefixed_sids,
            shape_points=pts,
        )

    return ds


def load_ibb_live(cache_dir: Path) -> Dataset:
    """Downloads and parses IBB IETT + Public Transport GTFS feeds."""
    merged = Dataset()
    for idx, pkg_id in enumerate(IBB_PACKAGES):
        prefix = "ibb_iett" if "iett" in pkg_id else "ibb_pt"
        files = fetch_ibb_package_files(pkg_id, cache_dir)
        ds = parse_gtfs_directory(files, prefix=prefix, city="istanbul")
        merged.merge_from(ds)
    return merged
