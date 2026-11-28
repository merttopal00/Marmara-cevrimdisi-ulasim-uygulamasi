from __future__ import annotations

import csv
import io
import math
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

# Marmara region bounds covering Istanbul + Kocaeli
MARMARA_BBOX = (40.50, 27.90, 41.60, 30.60)  # (min_lat, min_lon, max_lat, max_lon)

MODE_BITS: Dict[str, int] = {
    "bus": 1 << 0,
    "metrobus": 1 << 1,
    "metro": 1 << 2,
    "marmaray": 1 << 3,
    "tram": 1 << 4,
    "ferry": 1 << 5,
    "funicular": 1 << 6,
}

MODE_DEFAULT_COLORS: Dict[str, Tuple[str, str]] = {
    "bus": ("E53935", "FFFFFF"),
    "metrobus": ("FB8C00", "FFFFFF"),
    "metro": ("1E88E5", "FFFFFF"),
    "marmaray": ("00897B", "FFFFFF"),
    "tram": ("8E24AA", "FFFFFF"),
    "ferry": ("039BE5", "FFFFFF"),
    "funicular": ("6D4C41", "FFFFFF"),
}


@dataclass
class Agency:
    id: str
    name: str
    city: str  # 'istanbul' | 'kocaeli' | 'intercity'
    url: str = ""


@dataclass
class Stop:
    id: str
    city: str
    name: str
    lat: float
    lon: float
    parent_station: Optional[str] = None
    mode_mask: int = 0


@dataclass
class Route:
    id: str
    agency_id: str
    city: str
    short_name: str
    long_name: str
    mode: str
    color: str
    text_color: str


@dataclass
class Pattern:
    id: str
    route_id: str
    direction_id: int
    headsign: str
    stop_ids: List[str]
    shape_points: List[Tuple[float, float]] = field(default_factory=list)


@dataclass
class Dataset:
    agencies: Dict[str, Agency] = field(default_factory=dict)
    stops: Dict[str, Stop] = field(default_factory=dict)
    routes: Dict[str, Route] = field(default_factory=dict)
    patterns: Dict[str, Pattern] = field(default_factory=dict)

    def merge_from(self, other: "Dataset") -> None:
        self.agencies.update(other.agencies)
        for sid, stop in other.stops.items():
            if sid in self.stops:
                self.stops[sid].mode_mask |= stop.mode_mask
            else:
                self.stops[sid] = stop
        self.routes.update(other.routes)
        self.patterns.update(other.patterns)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def encode_polyline(points: Iterable[Tuple[float, float]]) -> str:
    """Encodes (lat, lon) points into Google Encoded Polyline format (precision 5)."""
    result: List[str] = []
    prev_lat = 0
    prev_lon = 0

    def _encode_value(v: int) -> None:
        v = ~(v << 1) if v < 0 else (v << 1)
        while v >= 0x20:
            result.append(chr((0x20 | (v & 0x1F)) + 63))
            v >>= 5
        result.append(chr(v + 63))

    for lat, lon in points:
        ilat = round(lat * 1e5)
        ilon = round(lon * 1e5)
        _encode_value(ilat - prev_lat)
        _encode_value(ilon - prev_lon)
        prev_lat, prev_lon = ilat, ilon
    return "".join(result)


def decode_bytes_auto(raw: bytes) -> str:
    """Decodes UTF-8 (with or without BOM) or falls back to Turkish Windows-1254."""
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw.decode("utf-8-sig")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp1254", errors="replace")


def fix_mojibake(text: str) -> str:
    """Repairs UTF-8 bytes that were double-encoded through cp1252/latin1 (seen in IETT routes.csv)."""
    if not text or not any(marker in text for marker in ("Ã", "Ä", "Å")):
        return text
    buf = bytearray()
    for ch in text:
        try:
            buf.extend(ch.encode("cp1252"))
        except UnicodeEncodeError:
            if ord(ch) < 256:
                buf.append(ord(ch))
            else:
                return text
    try:
        return buf.decode("utf-8")
    except UnicodeDecodeError:
        return text


def parse_coord(raw: str) -> Optional[float]:
    """Parses decimal coordinates, including IETT multi-dot format like 410.191.700.005.564."""
    s = (raw or "").strip()
    if not s:
        return None
    if s.count(".") <= 1:
        try:
            return float(s)
        except ValueError:
            return None
    digits = s.replace(".", "")
    if not digits.isdigit() or len(digits) < 4:
        return None
    try:
        return float(f"{digits[:2]}.{digits[2:]}")
    except ValueError:
        return None


def iter_csv_auto(path: Path) -> Iterable[Dict[str, str]]:
    """Streams a CSV file while handling UTF-8 vs Windows-1254 and ',' vs ';' delimiters."""
    sample = path.read_bytes()[:65536]
    encoding = "utf-8-sig"
    if not sample.startswith(b"\xef\xbb\xbf"):
        try:
            sample.decode("utf-8")
            encoding = "utf-8"
        except UnicodeDecodeError:
            encoding = "cp1254"

    first_line = sample.decode(encoding, errors="replace").splitlines()[0] if sample else ""
    delimiter = ";" if first_line.count(";") > first_line.count(",") else ","

    with path.open("r", encoding=encoding, errors="replace", newline="") as f:
        reader = csv.DictReader(f, delimiter=delimiter)
        for row in reader:
            yield {
                k.strip(): fix_mojibake(v.strip()) if isinstance(v, str) else ""
                for k, v in row.items()
                if k is not None
            }


def read_csv_bytes_auto(raw: bytes) -> List[Dict[str, str]]:
    text = decode_bytes_auto(raw)
    first_line = text.splitlines()[0] if text else ""
    delimiter = ";" if first_line.count(";") > first_line.count(",") else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    return [
        {
            k.strip(): fix_mojibake(v.strip()) if isinstance(v, str) else ""
            for k, v in row.items()
            if k is not None
        }
        for row in reader
    ]


def fold_turkish(text: str) -> str:
    """Normalizes Turkish characters to ASCII equivalents for forgiving offline search."""
    table = str.maketrans({
        "ç": "c", "Ç": "c",
        "ğ": "g", "Ğ": "g",
        "ı": "i", "I": "i",
        "İ": "i", "i": "i",
        "ö": "o", "Ö": "o",
        "ş": "s", "Ş": "s",
        "ü": "u", "Ü": "u",
    })
    return text.translate(table).lower()


def in_marmara_bbox(lat: float, lon: float) -> bool:
    min_lat, min_lon, max_lat, max_lon = MARMARA_BBOX
    return min_lat <= lat <= max_lat and min_lon <= lon <= max_lon


def normalize_color(raw: str, mode: str) -> Tuple[str, str]:
    cleaned = re.sub(r"[^0-9A-Fa-f]", "", raw or "")
    if len(cleaned) == 6:
        return cleaned.upper(), "FFFFFF"
    return MODE_DEFAULT_COLORS.get(mode, ("455A64", "FFFFFF"))


def classify_gtfs_mode(
    route_type_raw: str,
    short_name: str,
    long_name: str,
    agency_name: str,
) -> str:
    """Maps GTFS route_type + Turkish transit naming conventions to normalized mode."""
    rt = str(route_type_raw or "").strip()
    sn = (short_name or "").upper().strip()
    ln = (long_name or "").upper()
    ag = (agency_name or "").upper()

    if "MARMARAY" in ln or "TCDD" in ag or sn in {"MR", "B1", "B2"} or "HALKALI - GEBZE" in ln or "GEBZE - HALKALI" in ln:
        return "marmaray"
    if sn.startswith("34") and (
        "METROB" in ln or sn in {"34", "34A", "34AS", "34BZ", "34C", "34G", "34T", "34U", "34Z"}
    ):
        return "metrobus"
    if rt == "4" or "VAPUR" in ln or "ŞEHİR" in ag or "SEHIR" in ag or "TURYOL" in ag or "DENTUR" in ag or "IDO" in ag or "İDO" in ag:
        return "ferry"
    if rt in {"7", "1400"} or sn.startswith("F") and len(sn) <= 3 or "FÜNİKÜLER" in ln or "FUNIKULER" in ln:
        return "funicular"
    if rt in {"0", "900"} or (sn.startswith("T") and sn[1:].isdigit()) or "TRAMVAY" in ln or "AKÇARAY" in ln or "AKCARAY" in ln:
        return "tram"
    if rt in {"1", "400", "401", "402"} or (sn.startswith("M") and len(sn) <= 4 and any(c.isdigit() for c in sn)):
        return "metro"
    if rt == "2":
        return "marmaray"
    return "bus"
