from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path

from etl.build_bundle import compute_transfer_edges, write_sqlite_bundle
from etl.common import Stop, classify_gtfs_mode, decode_bytes_auto, encode_polyline, fix_mojibake, parse_coord
from etl.ibb_gtfs import parse_gtfs_directory
from etl.kocaeli_osm import parse_overpass_transit
from etl.seed_demo_data import build_demo_dataset


class TestETL(unittest.TestCase):
    def test_turkish_encoding_detection(self) -> None:
        cp1254_bytes = "Şehir Hatları - Kadıköy İskele".encode("cp1254")
        self.assertEqual(decode_bytes_auto(cp1254_bytes), "Şehir Hatları - Kadıköy İskele")

        utf8_bytes = "Üsküdar Marmaray İstasyonu".encode("utf-8")
        self.assertEqual(decode_bytes_auto(utf8_bytes), "Üsküdar Marmaray İstasyonu")

        self.assertEqual(fix_mojibake("KADIKÃ–Y - KÄ°RAZLITEPE"), "KADIKÖY - KİRAZLITEPE")
        self.assertAlmostEqual(parse_coord("410.191.700.005.564") or 0.0, 41.01917, places=5)
        self.assertAlmostEqual(parse_coord("28.9850") or 0.0, 28.9850, places=5)

    def test_mode_classification(self) -> None:
        self.assertEqual(classify_gtfs_mode("3", "34G", "Beylikdüzü - Söğütlüçeşme Metrobüs", "IETT"), "metrobus")
        self.assertEqual(classify_gtfs_mode("2", "B1", "Halkalı - Gebze Marmaray", "TCDD"), "marmaray")
        self.assertEqual(classify_gtfs_mode("1", "M4", "Kadıköy - Sabiha Gökçen", "Metro İstanbul"), "metro")
        self.assertEqual(classify_gtfs_mode("4", "KDK-BSK", "Kadıköy - Beşiktaş", "Şehirhatları"), "ferry")
        self.assertEqual(classify_gtfs_mode("0", "T1", "Kabataş - Bağcılar", "Metro İstanbul"), "tram")
        self.assertEqual(classify_gtfs_mode("3", "500T", "Tuzla - Cevizlibağ", "IETT"), "bus")

    def test_polyline_encode(self) -> None:
        encoded = encode_polyline([(41.0082, 28.9784), (40.9909, 29.0227)])
        self.assertTrue(len(encoded) > 4)

    def test_spatial_transfer_edges(self) -> None:
        stops = {
            "a": Stop("a", "istanbul", "Stop A", 41.0000, 29.0000),
            "b": Stop("b", "istanbul", "Stop B", 41.0010, 29.0010),  # ~139m
            "c": Stop("c", "istanbul", "Stop C", 41.0500, 29.0500),  # far away
        }
        edges = compute_transfer_edges(stops, max_walk_m=300)
        pairs = {(e[0], e[1]) for e in edges}
        self.assertIn(("a", "b"), pairs)
        self.assertIn(("b", "a"), pairs)
        self.assertNotIn(("a", "c"), pairs)

    def test_gtfs_parser_and_overpass_parser(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "agency.csv").write_text(
                "agency_id,agency_name,agency_url\n1,IETT,https://iett.istanbul\n",
                encoding="utf-8",
            )
            (root / "stops.csv").write_text(
                "stop_id,stop_name,stop_lat,stop_lon\nS1,Taksim,41.0369,28.9850\nS2,Levent,41.0772,29.0125\n",
                encoding="utf-8",
            )
            (root / "routes.csv").write_text(
                "route_id,agency_id,route_short_name,route_long_name,route_type\nR1,1,500T,Tuzla - Cevizlibağ,3\n",
                encoding="utf-8",
            )
            (root / "trips.csv").write_text(
                "route_id,trip_id,direction_id,trip_headsign\nR1,T1,0,Levent\nR1,T2,0,Levent\n",
                encoding="utf-8",
            )
            (root / "stop_times.csv").write_text(
                "trip_id,stop_id,stop_sequence\nT1,S1,1\nT1,S2,2\nT2,S1,1\nT2,S2,2\n",
                encoding="utf-8",
            )
            ds = parse_gtfs_directory(
                {
                    "agency": root / "agency.csv",
                    "stops": root / "stops.csv",
                    "routes": root / "routes.csv",
                    "trips": root / "trips.csv",
                    "stop_times": root / "stop_times.csv",
                },
                prefix="test",
            )
            self.assertEqual(len(ds.routes), 1)
            self.assertEqual(len(ds.patterns), 1)  # T1 and T2 deduplicated into 1 pattern

        overpass_sample = {
            "elements": [
                {
                    "type": "node",
                    "id": 101,
                    "lat": 40.7634,
                    "lon": 29.9255,
                    "tags": {"name": "İzmit Gar", "highway": "bus_stop"},
                },
                {
                    "type": "node",
                    "id": 102,
                    "lat": 40.7689,
                    "lon": 29.9748,
                    "tags": {"name": "İzmit Otogar", "highway": "bus_stop"},
                },
                {
                    "type": "relation",
                    "id": 999,
                    "tags": {"type": "route", "route": "bus", "ref": "200", "name": "İzmit - Kartal"},
                    "members": [
                        {"type": "node", "ref": 101, "role": "platform"},
                        {"type": "node", "ref": 102, "role": "platform"},
                    ],
                },
            ]
        }
        kds = parse_overpass_transit(overpass_sample)
        self.assertEqual(len(kds.routes), 1)
        self.assertEqual(len(kds.stops), 2)

    def test_demo_sqlite_bundle_fts_and_integrity(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_db = Path(tmp) / "marmara_transit.sqlite"
            manifest = write_sqlite_bundle(build_demo_dataset(), out_db)
            self.assertGreater(manifest["counts"]["stops"], 25)
            self.assertGreater(manifest["counts"]["routes"], 10)
            self.assertTrue(out_db.exists())
            self.assertTrue(Path(str(out_db) + ".gz").exists())

            conn = sqlite3.connect(str(out_db))
            try:
                fts_stops = conn.execute(
                    "SELECT stop_id, name FROM stops_fts WHERE stops_fts MATCH 'kadikoy*'"
                ).fetchall()
                self.assertTrue(any("Kadıköy" in row[1] for row in fts_stops))

                fts_routes = conn.execute(
                    "SELECT route_id, short_name FROM routes_fts WHERE routes_fts MATCH '500T*'"
                ).fetchall()
                self.assertEqual(len(fts_routes), 1)
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
