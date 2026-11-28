from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import shutil
import sqlite3
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Tuple

from .common import Dataset, Stop, encode_polyline, fold_turkish, haversine_m
from .ibb_gtfs import load_ibb_live
from .kocaeli_osm import load_kocaeli_live
from .seed_demo_data import build_demo_dataset

SCHEMA_PATH = Path(__file__).with_name("schema.sql")


def compute_transfer_edges(
    stops: Dict[str, Stop],
    max_walk_m: float = 400.0,
    walk_speed_mps: float = 1.25,
    max_neighbors_per_stop: int = 8,
) -> List[Tuple[str, str, int, int]]:
    """
    Computes symmetric walking transfer edges between nearby stops using a spatial grid
    so it scales cleanly in O(N) even across 20,000+ Marmara stops.
    """
    # ~500m grid cells around 41N
    lat_cell = 0.0045
    lon_cell = 0.0060

    grid: Dict[Tuple[int, int], List[Stop]] = defaultdict(list)
    for stop in stops.values():
        cx = math.floor(stop.lat / lat_cell)
        cy = math.floor(stop.lon / lon_cell)
        grid[(cx, cy)].append(stop)

    edges: List[Tuple[str, str, int, int]] = []
    for stop in stops.values():
        cx = math.floor(stop.lat / lat_cell)
        cy = math.floor(stop.lon / lon_cell)
        candidates: List[Tuple[float, str]] = []

        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for nb in grid.get((cx + dx, cy + dy), ()):
                    if nb.id == stop.id:
                        continue
                    dist = haversine_m(stop.lat, stop.lon, nb.lat, nb.lon)
                    if dist <= max_walk_m:
                        candidates.append((dist, nb.id))

        candidates.sort(key=lambda item: item[0])
        for dist, nb_id in candidates[:max_neighbors_per_stop]:
            dist_m = max(1, int(round(dist)))
            walk_sec = max(15, int(round(dist / walk_speed_mps)))
            edges.append((stop.id, nb_id, dist_m, walk_sec))

    return edges


def write_sqlite_bundle(dataset: Dataset, out_sqlite: Path, max_transfer_m: float = 600.0) -> Dict:
    out_sqlite.parent.mkdir(parents=True, exist_ok=True)
    if out_sqlite.exists():
        out_sqlite.unlink()

    conn = sqlite3.connect(str(out_sqlite))
    try:
        conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))

        with conn:
            conn.executemany(
                "INSERT INTO agencies (id, name, city, url) VALUES (?, ?, ?, ?)",
                [(a.id, a.name, a.city, a.url) for a in dataset.agencies.values()],
            )

            conn.executemany(
                "INSERT INTO stops (id, city, name, lat, lon, mode_mask, parent_station) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [
                    (s.id, s.city, s.name, s.lat, s.lon, s.mode_mask, s.parent_station)
                    for s in dataset.stops.values()
                ],
            )

            conn.executemany(
                "INSERT INTO routes (id, agency_id, city, short_name, long_name, mode, color, text_color) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (r.id, r.agency_id, r.city, r.short_name, r.long_name, r.mode, r.color, r.text_color)
                    for r in dataset.routes.values()
                ],
            )

            pattern_rows = []
            pattern_stop_rows = []
            for p in dataset.patterns.values():
                poly = encode_polyline(p.shape_points) if p.shape_points else ""
                pattern_rows.append(
                    (p.id, p.route_id, p.direction_id, p.headsign, len(p.stop_ids), poly)
                )
                for idx, sid in enumerate(p.stop_ids):
                    pattern_stop_rows.append((p.id, idx, sid))

            conn.executemany(
                "INSERT INTO patterns (id, route_id, direction_id, headsign, stop_count, shape_polyline) VALUES (?, ?, ?, ?, ?, ?)",
                pattern_rows,
            )
            conn.executemany(
                "INSERT INTO pattern_stops (pattern_id, seq, stop_id) VALUES (?, ?, ?)",
                pattern_stop_rows,
            )

            transfer_edges = compute_transfer_edges(dataset.stops, max_walk_m=max_transfer_m)
            conn.executemany(
                "INSERT INTO transfer_edges (from_stop_id, to_stop_id, distance_m, walk_sec) VALUES (?, ?, ?, ?)",
                transfer_edges,
            )

            # Populate FTS5 search indexes with Turkish-folded text for forgiving queries
            conn.executemany(
                "INSERT INTO stops_fts (stop_id, name, city) VALUES (?, ?, ?)",
                [(s.id, f"{s.name} {fold_turkish(s.name)}", s.city) for s in dataset.stops.values()],
            )
            conn.executemany(
                "INSERT INTO routes_fts (route_id, short_name, long_name, mode, city) VALUES (?, ?, ?, ?, ?)",
                [
                    (
                        r.id,
                        f"{r.short_name} {fold_turkish(r.short_name)}",
                        f"{r.long_name} {fold_turkish(r.long_name)}",
                        r.mode,
                        r.city,
                    )
                    for r in dataset.routes.values()
                ],
            )

            built_at = datetime.now(timezone.utc).isoformat()
            meta = {
                "schema_version": "1",
                "built_at": built_at,
                "stop_count": str(len(dataset.stops)),
                "route_count": str(len(dataset.routes)),
                "pattern_count": str(len(dataset.patterns)),
                "transfer_count": str(len(transfer_edges)),
            }
            conn.executemany(
                "INSERT INTO metadata (key, value) VALUES (?, ?)",
                list(meta.items()),
            )

        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
        conn.execute("PRAGMA journal_mode = DELETE;")
        conn.execute("VACUUM;")
    finally:
        conn.close()

    # Gzip bundle + manifest
    gz_path = Path(str(out_sqlite) + ".gz")
    with out_sqlite.open("rb") as src, gzip.open(gz_path, "wb", compresslevel=9) as dst:
        shutil.copyfileobj(src, dst)

    sha256 = hashlib.sha256(out_sqlite.read_bytes()).hexdigest()
    manifest = {
        "schema_version": 1,
        "built_at": built_at,
        "sqlite_file": out_sqlite.name,
        "gzip_file": gz_path.name,
        "sqlite_bytes": out_sqlite.stat().st_size,
        "gzip_bytes": gz_path.stat().st_size,
        "sha256": sha256,
        "counts": {
            "agencies": len(dataset.agencies),
            "stops": len(dataset.stops),
            "routes": len(dataset.routes),
            "patterns": len(dataset.patterns),
            "transfers": len(transfer_edges),
        },
    }
    manifest_path = out_sqlite.with_name("manifest.json")
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    return manifest


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build Marmara Offline Transit SQLite bundle")
    parser.add_argument(
        "--source",
        choices=("demo", "ibb", "kocaeli", "all"),
        default="demo",
        help="Data source: demo (fast starter), ibb (live CKAN GTFS), kocaeli (live OSM), all (ibb+kocaeli)",
    )
    parser.add_argument(
        "--out",
        default=str(Path(__file__).resolve().parent / "dist" / "marmara_transit.sqlite"),
        help="Output SQLite file path",
    )
    parser.add_argument(
        "--cache-dir",
        default=str(Path(__file__).resolve().parent / ".cache"),
        help="Cache directory for downloaded feeds",
    )
    parser.add_argument(
        "--max-transfer-m",
        type=float,
        default=600.0,
        help="Maximum walking transfer radius between stops in meters",
    )
    args = parser.parse_args(argv)

    cache_dir = Path(args.cache_dir)
    dataset = Dataset()

    if args.source == "demo":
        dataset = build_demo_dataset()
    else:
        if args.source in ("ibb", "all"):
            print("[ETL] Fetching IBB GTFS datasets...")
            dataset.merge_from(load_ibb_live(cache_dir))
        if args.source in ("kocaeli", "all"):
            print("[ETL] Fetching Kocaeli OSM transit routes...")
            try:
                dataset.merge_from(load_kocaeli_live(cache_dir))
            except Exception as exc:
                print(f"[ETL] Warning: Kocaeli Overpass fetch failed ({exc}). Merging Kocaeli starter routes.")
                demo = build_demo_dataset()
                for aid, ag in demo.agencies.items():
                    if ag.city == "kocaeli":
                        dataset.agencies[aid] = ag
                for rid, rt in demo.routes.items():
                    if rt.city == "kocaeli":
                        dataset.routes[rid] = rt
                for pid, pat in demo.patterns.items():
                    if pat.route_id in dataset.routes and demo.routes.get(pat.route_id, None) and demo.routes[pat.route_id].city == "kocaeli":
                        for sid in pat.stop_ids:
                            if sid in demo.stops:
                                dataset.stops[sid] = demo.stops[sid]
                        dataset.patterns[pid] = pat

    manifest = write_sqlite_bundle(dataset, Path(args.out), max_transfer_m=args.max_transfer_m)
    print(json.dumps(manifest, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
