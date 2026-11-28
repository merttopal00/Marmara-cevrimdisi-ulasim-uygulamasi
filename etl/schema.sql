PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agencies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL, -- 'istanbul' | 'kocaeli' | 'intercity'
    url TEXT
);

CREATE TABLE IF NOT EXISTS stops (
    id TEXT PRIMARY KEY,
    city TEXT NOT NULL,
    name TEXT NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    mode_mask INTEGER NOT NULL DEFAULT 0, -- bitmask of modes serving this stop
    parent_station TEXT
);

CREATE INDEX IF NOT EXISTS idx_stops_lat_lon ON stops(lat, lon);
CREATE INDEX IF NOT EXISTS idx_stops_city ON stops(city);

CREATE TABLE IF NOT EXISTS routes (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL REFERENCES agencies(id),
    city TEXT NOT NULL,
    short_name TEXT NOT NULL,
    long_name TEXT NOT NULL,
    mode TEXT NOT NULL, -- 'bus' | 'metrobus' | 'metro' | 'marmaray' | 'tram' | 'ferry' | 'funicular'
    color TEXT NOT NULL,
    text_color TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_routes_mode ON routes(mode);
CREATE INDEX IF NOT EXISTS idx_routes_short_name ON routes(short_name);

CREATE TABLE IF NOT EXISTS patterns (
    id TEXT PRIMARY KEY,
    route_id TEXT NOT NULL REFERENCES routes(id),
    direction_id INTEGER NOT NULL DEFAULT 0,
    headsign TEXT NOT NULL,
    stop_count INTEGER NOT NULL DEFAULT 0,
    shape_polyline TEXT -- Google-encoded polyline (precision 5)
);

CREATE INDEX IF NOT EXISTS idx_patterns_route ON patterns(route_id, direction_id);

CREATE TABLE IF NOT EXISTS pattern_stops (
    pattern_id TEXT NOT NULL REFERENCES patterns(id),
    seq INTEGER NOT NULL,
    stop_id TEXT NOT NULL REFERENCES stops(id),
    PRIMARY KEY (pattern_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_pattern_stops_stop ON pattern_stops(stop_id, pattern_id);

CREATE TABLE IF NOT EXISTS transfer_edges (
    from_stop_id TEXT NOT NULL REFERENCES stops(id),
    to_stop_id TEXT NOT NULL REFERENCES stops(id),
    distance_m INTEGER NOT NULL,
    walk_sec INTEGER NOT NULL,
    PRIMARY KEY (from_stop_id, to_stop_id)
);

CREATE INDEX IF NOT EXISTS idx_transfer_from ON transfer_edges(from_stop_id);

-- FTS5 tables for fast offline Turkish-tolerant search
CREATE VIRTUAL TABLE IF NOT EXISTS stops_fts USING fts5(
    stop_id UNINDEXED,
    name,
    city UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE IF NOT EXISTS routes_fts USING fts5(
    route_id UNINDEXED,
    short_name,
    long_name,
    mode UNINDEXED,
    city UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
);
