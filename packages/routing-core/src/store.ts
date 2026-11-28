import { boundingBox, decodePolyline, estimateWalkSeconds, foldTurkish, haversineMeters } from './geo';
import {
  DatasetMetadata,
  NearbyStop,
  PassingRoute,
  PatternDetail,
  Route,
  RouteDetail,
  SearchResult,
  SqlAdapter,
  Stop,
  TransitMode,
} from './types';

export interface GraphPattern {
  id: string;
  routeId: string;
  directionId: number;
  headsign: string;
  stopIds: string[];
  cumDistM: number[];
  shapePolyline: string;
}

export interface GraphTransfer {
  toStopId: string;
  distanceM: number;
  walkSec: number;
}

export interface RoutingGraph {
  stopsById: Map<string, Stop>;
  stopsList: Stop[];
  routesById: Map<string, Route>;
  patternsById: Map<string, GraphPattern>;
  stopPatterns: Map<string, Array<{ patternId: string; seq: number }>>;
  transfersByStop: Map<string, GraphTransfer[]>;
}

interface StopRow {
  id: string;
  city: string;
  name: string;
  lat: number;
  lon: number;
  mode_mask: number;
  parent_station: string | null;
}

interface RouteRow {
  id: string;
  agency_id: string;
  agency_name?: string;
  city: string;
  short_name: string;
  long_name: string;
  mode: TransitMode;
  color: string;
  text_color: string;
}

function mapStop(r: StopRow): Stop {
  return {
    id: r.id,
    city: r.city,
    name: r.name,
    lat: Number(r.lat),
    lon: Number(r.lon),
    modeMask: Number(r.mode_mask ?? 0),
    parentStation: r.parent_station ?? null,
  };
}

function mapRoute(r: RouteRow): Route {
  return {
    id: r.id,
    agencyId: r.agency_id,
    agencyName: r.agency_name,
    city: r.city,
    shortName: r.short_name,
    longName: r.long_name,
    mode: r.mode,
    color: r.color,
    textColor: r.text_color,
  };
}

function buildFtsMatchQuery(rawQuery: string): string | null {
  const folded = foldTurkish(rawQuery).trim();
  const tokens = folded
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `${t}*`).join(' ');
}

export class TransitStore {
  private graphCache: RoutingGraph | null = null;

  constructor(private readonly db: SqlAdapter) {}

  clearGraphCache(): void {
    this.graphCache = null;
  }

  async getMetadata(): Promise<DatasetMetadata> {
    const rows = await this.db.getAll<{ key: string; value: string }>(
      'SELECT key, value FROM metadata',
    );
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      builtAt: map.get('built_at') ?? '',
      stopCount: Number(map.get('stop_count') ?? 0),
      routeCount: Number(map.get('route_count') ?? 0),
      patternCount: Number(map.get('pattern_count') ?? 0),
      transferCount: Number(map.get('transfer_count') ?? 0),
    };
  }

  async getStopById(stopId: string): Promise<Stop | null> {
    const row = await this.db.getFirst<StopRow>(
      'SELECT id, city, name, lat, lon, mode_mask, parent_station FROM stops WHERE id = ?',
      [stopId],
    );
    return row ? mapStop(row) : null;
  }

  async getRoutesAtStop(stopId: string): Promise<PassingRoute[]> {
    const rows = await this.db.getAll<{
      route_id: string;
      pattern_id: string;
      direction_id: number;
      short_name: string;
      long_name: string;
      headsign: string;
      mode: TransitMode;
      color: string;
      text_color: string;
      city: string;
      seq: number;
      stop_count: number;
    }>(
      `SELECT r.id AS route_id,
              p.id AS pattern_id,
              p.direction_id,
              r.short_name,
              r.long_name,
              p.headsign,
              r.mode,
              r.color,
              r.text_color,
              r.city,
              ps.seq,
              p.stop_count
       FROM pattern_stops ps
       JOIN patterns p ON p.id = ps.pattern_id
       JOIN routes r ON r.id = p.route_id
       WHERE ps.stop_id = ?
       ORDER BY
         CASE r.mode
           WHEN 'marmaray' THEN 1
           WHEN 'metro' THEN 2
           WHEN 'metrobus' THEN 3
           WHEN 'tram' THEN 4
           WHEN 'ferry' THEN 5
           WHEN 'funicular' THEN 6
           ELSE 7
         END,
         r.short_name,
         p.direction_id`,
      [stopId],
    );

    return rows.map((r) => ({
      routeId: r.route_id,
      patternId: r.pattern_id,
      directionId: Number(r.direction_id),
      shortName: r.short_name,
      longName: r.long_name,
      headsign: r.headsign,
      mode: r.mode,
      color: r.color,
      textColor: r.text_color,
      city: r.city,
      seq: Number(r.seq),
      stopCount: Number(r.stop_count),
    }));
  }

  async findNearbyStops(
    lat: number,
    lon: number,
    radiusM = 900,
    limit = 12,
  ): Promise<NearbyStop[]> {
    const bbox = boundingBox(lat, lon, radiusM);
    const rows = await this.db.getAll<StopRow>(
      `SELECT id, city, name, lat, lon, mode_mask, parent_station
       FROM stops
       WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
      [bbox.minLat, bbox.maxLat, bbox.minLon, bbox.maxLon],
    );

    const withDist = rows
      .map((r) => {
        const stop = mapStop(r);
        const distanceM = Math.round(haversineMeters(lat, lon, stop.lat, stop.lon));
        return { stop, distanceM };
      })
      .filter((x) => x.distanceM <= radiusM)
      .sort((a, b) => a.distanceM - b.distanceM)
      .slice(0, limit);

    const results: NearbyStop[] = [];
    for (const item of withDist) {
      const routes = await this.getRoutesAtStop(item.stop.id);
      results.push({
        stop: item.stop,
        distanceM: item.distanceM,
        walkSec: estimateWalkSeconds(item.distanceM),
        routes,
      });
    }
    return results;
  }

  async search(query: string, modeFilter?: TransitMode | 'all', limit = 25): Promise<SearchResult> {
    const ftsQuery = buildFtsMatchQuery(query);
    if (!ftsQuery) {
      const routes = await this.getAllRoutes(modeFilter, undefined, limit);
      return { stops: [], routes };
    }

    const stopRows = await this.db.getAll<StopRow>(
      `SELECT s.id, s.city, s.name, s.lat, s.lon, s.mode_mask, s.parent_station
       FROM stops_fts f
       JOIN stops s ON s.id = f.stop_id
       WHERE stops_fts MATCH ?
       LIMIT ?`,
      [ftsQuery, limit],
    );

    const hasModeFilter = modeFilter && modeFilter !== 'all';
    const routeSql = hasModeFilter
      ? `SELECT r.id, r.agency_id, a.name AS agency_name, r.city, r.short_name, r.long_name, r.mode, r.color, r.text_color
         FROM routes_fts f
         JOIN routes r ON r.id = f.route_id
         LEFT JOIN agencies a ON a.id = r.agency_id
         WHERE routes_fts MATCH ? AND r.mode = ?
         LIMIT ?`
      : `SELECT r.id, r.agency_id, a.name AS agency_name, r.city, r.short_name, r.long_name, r.mode, r.color, r.text_color
         FROM routes_fts f
         JOIN routes r ON r.id = f.route_id
         LEFT JOIN agencies a ON a.id = r.agency_id
         WHERE routes_fts MATCH ?
         LIMIT ?`;

    const routeRows = hasModeFilter
      ? await this.db.getAll<RouteRow>(routeSql, [ftsQuery, modeFilter, limit])
      : await this.db.getAll<RouteRow>(routeSql, [ftsQuery, limit]);

    return {
      stops: stopRows.map(mapStop),
      routes: routeRows.map(mapRoute),
    };
  }

  async getAllRoutes(
    modeFilter?: TransitMode | 'all',
    cityFilter?: string,
    limit = 200,
  ): Promise<Route[]> {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (modeFilter && modeFilter !== 'all') {
      clauses.push('r.mode = ?');
      params.push(modeFilter);
    }
    if (cityFilter && cityFilter !== 'all') {
      clauses.push('r.city = ?');
      params.push(cityFilter);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    const rows = await this.db.getAll<RouteRow>(
      `SELECT r.id, r.agency_id, a.name AS agency_name, r.city, r.short_name, r.long_name, r.mode, r.color, r.text_color
       FROM routes r
       LEFT JOIN agencies a ON a.id = r.agency_id
       ${where}
       ORDER BY r.city, r.mode, r.short_name
       LIMIT ?`,
      params,
    );
    return rows.map(mapRoute);
  }

  async getRouteDetail(routeId: string): Promise<RouteDetail | null> {
    const routeRow = await this.db.getFirst<RouteRow>(
      `SELECT r.id, r.agency_id, a.name AS agency_name, r.city, r.short_name, r.long_name, r.mode, r.color, r.text_color
       FROM routes r
       LEFT JOIN agencies a ON a.id = r.agency_id
       WHERE r.id = ?`,
      [routeId],
    );
    if (!routeRow) return null;

    const patternRows = await this.db.getAll<{
      id: string;
      route_id: string;
      direction_id: number;
      headsign: string;
      shape_polyline: string | null;
    }>(
      `SELECT id, route_id, direction_id, headsign, shape_polyline
       FROM patterns
       WHERE route_id = ?
       ORDER BY direction_id, stop_count DESC`,
      [routeId],
    );

    const patterns: PatternDetail[] = [];
    for (const p of patternRows) {
      const stopRows = await this.db.getAll<StopRow>(
        `SELECT s.id, s.city, s.name, s.lat, s.lon, s.mode_mask, s.parent_station
         FROM pattern_stops ps
         JOIN stops s ON s.id = ps.stop_id
         WHERE ps.pattern_id = ?
         ORDER BY ps.seq ASC`,
        [p.id],
      );
      const stops = stopRows.map(mapStop);
      const decoded = p.shape_polyline ? decodePolyline(p.shape_polyline) : [];
      const coordinates =
        decoded.length >= 2 ? decoded : stops.map((s) => ({ lat: s.lat, lon: s.lon }));
      patterns.push({
        id: p.id,
        routeId: p.route_id,
        directionId: Number(p.direction_id),
        headsign: p.headsign,
        stops,
        coordinates,
      });
    }

    return { route: mapRoute(routeRow), patterns };
  }

  async loadRoutingGraph(): Promise<RoutingGraph> {
    if (this.graphCache) return this.graphCache;

    const [stopRows, routeRows, patternRows, psRows, transferRows] = await Promise.all([
      this.db.getAll<StopRow>('SELECT id, city, name, lat, lon, mode_mask, parent_station FROM stops'),
      this.db.getAll<RouteRow>(
        'SELECT id, agency_id, city, short_name, long_name, mode, color, text_color FROM routes',
      ),
      this.db.getAll<{
        id: string;
        route_id: string;
        direction_id: number;
        headsign: string;
        shape_polyline: string | null;
      }>('SELECT id, route_id, direction_id, headsign, shape_polyline FROM patterns'),
      this.db.getAll<{ pattern_id: string; seq: number; stop_id: string }>(
        'SELECT pattern_id, seq, stop_id FROM pattern_stops ORDER BY pattern_id, seq ASC',
      ),
      this.db.getAll<{
        from_stop_id: string;
        to_stop_id: string;
        distance_m: number;
        walk_sec: number;
      }>('SELECT from_stop_id, to_stop_id, distance_m, walk_sec FROM transfer_edges'),
    ]);

    const stopsById = new Map<string, Stop>();
    const stopsList: Stop[] = [];
    for (const r of stopRows) {
      const s = mapStop(r);
      stopsById.set(s.id, s);
      stopsList.push(s);
    }

    const routesById = new Map<string, Route>();
    for (const r of routeRows) {
      routesById.set(r.id, mapRoute(r));
    }

    const patternStopMap = new Map<string, string[]>();
    const stopPatterns = new Map<string, Array<{ patternId: string; seq: number }>>();

    for (const row of psRows) {
      let arr = patternStopMap.get(row.pattern_id);
      if (!arr) {
        arr = [];
        patternStopMap.set(row.pattern_id, arr);
      }
      const seqIdx = arr.length;
      arr.push(row.stop_id);

      let sp = stopPatterns.get(row.stop_id);
      if (!sp) {
        sp = [];
        stopPatterns.set(row.stop_id, sp);
      }
      sp.push({ patternId: row.pattern_id, seq: seqIdx });
    }

    const patternsById = new Map<string, GraphPattern>();
    for (const p of patternRows) {
      const stopIds = patternStopMap.get(p.id) ?? [];
      if (stopIds.length < 2) continue;

      const cumDistM: number[] = [0];
      for (let i = 1; i < stopIds.length; i++) {
        const prev = stopsById.get(stopIds[i - 1]);
        const cur = stopsById.get(stopIds[i]);
        const seg = prev && cur ? haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon) : 0;
        cumDistM.push(cumDistM[i - 1] + seg);
      }

      patternsById.set(p.id, {
        id: p.id,
        routeId: p.route_id,
        directionId: Number(p.direction_id),
        headsign: p.headsign,
        stopIds,
        cumDistM,
        shapePolyline: p.shape_polyline ?? '',
      });
    }

    const transfersByStop = new Map<string, GraphTransfer[]>();
    for (const t of transferRows) {
      let arr = transfersByStop.get(t.from_stop_id);
      if (!arr) {
        arr = [];
        transfersByStop.set(t.from_stop_id, arr);
      }
      arr.push({
        toStopId: t.to_stop_id,
        distanceM: Number(t.distance_m),
        walkSec: Number(t.walk_sec),
      });
    }

    this.graphCache = {
      stopsById,
      stopsList,
      routesById,
      patternsById,
      stopPatterns,
      transfersByStop,
    };
    return this.graphCache;
  }
}
