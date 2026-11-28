export type TransitMode =
  | 'bus'
  | 'metrobus'
  | 'metro'
  | 'marmaray'
  | 'tram'
  | 'ferry'
  | 'funicular';

export interface ModeMeta {
  label: string;
  shortLabel: string;
  color: string;
  speedMps: number;
  dwellSecPerStop: number;
  comfortWeight: number;
}

export const MODE_META: Record<TransitMode, ModeMeta> = {
  bus: {
    label: 'Otobüs',
    shortLabel: 'Otobüs',
    color: '#E53935',
    speedMps: 6.2, // ~22 km/h urban avg
    dwellSecPerStop: 22,
    comfortWeight: 1.08,
  },
  metrobus: {
    label: 'Metrobüs',
    shortLabel: 'Metrobüs',
    color: '#FB8C00',
    speedMps: 11.0, // ~40 km/h dedicated lane
    dwellSecPerStop: 20,
    comfortWeight: 0.96,
  },
  metro: {
    label: 'Metro',
    shortLabel: 'Metro',
    color: '#1E88E5',
    speedMps: 12.5, // ~45 km/h
    dwellSecPerStop: 22,
    comfortWeight: 0.9,
  },
  marmaray: {
    label: 'Marmaray',
    shortLabel: 'Marmaray',
    color: '#00897B',
    speedMps: 14.0, // ~50 km/h
    dwellSecPerStop: 25,
    comfortWeight: 0.88,
  },
  tram: {
    label: 'Tramvay',
    shortLabel: 'Tramvay',
    color: '#8E24AA',
    speedMps: 6.5, // ~23 km/h
    dwellSecPerStop: 22,
    comfortWeight: 0.98,
  },
  ferry: {
    label: 'Vapur',
    shortLabel: 'Vapur',
    color: '#039BE5',
    speedMps: 7.5, // ~27 km/h
    dwellSecPerStop: 40,
    comfortWeight: 0.94,
  },
  funicular: {
    label: 'Füniküler',
    shortLabel: 'Füniküler',
    color: '#6D4C41',
    speedMps: 6.0,
    dwellSecPerStop: 20,
    comfortWeight: 0.95,
  },
};

export interface SqlAdapter {
  getAll<T = Record<string, unknown>>(sql: string, params?: (string | number | null)[]): Promise<T[]>;
  getFirst<T = Record<string, unknown>>(sql: string, params?: (string | number | null)[]): Promise<T | null>;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Stop {
  id: string;
  city: string;
  name: string;
  lat: number;
  lon: number;
  modeMask: number;
  parentStation: string | null;
}

export interface Route {
  id: string;
  agencyId: string;
  agencyName?: string;
  city: string;
  shortName: string;
  longName: string;
  mode: TransitMode;
  color: string;
  textColor: string;
}

export interface PassingRoute {
  routeId: string;
  patternId: string;
  directionId: number;
  shortName: string;
  longName: string;
  headsign: string;
  mode: TransitMode;
  color: string;
  textColor: string;
  city: string;
  seq: number;
  stopCount: number;
}

export interface NearbyStop {
  stop: Stop;
  distanceM: number;
  walkSec: number;
  routes: PassingRoute[];
}

export interface PatternDetail {
  id: string;
  routeId: string;
  directionId: number;
  headsign: string;
  stops: Stop[];
  coordinates: LatLon[];
}

export interface RouteDetail {
  route: Route;
  patterns: PatternDetail[];
}

export interface SearchResult {
  stops: Stop[];
  routes: Route[];
}

export type RouteEndpoint =
  | { kind: 'coords'; lat: number; lon: number; label?: string }
  | { kind: 'stop'; stopId: string };

export type RoutingProfile = 'balanced' | 'rail_ferry' | 'min_transfers' | 'least_walking';

export interface WalkLeg {
  type: 'walk';
  fromName: string;
  toName: string;
  fromStopId?: string;
  toStopId?: string;
  distanceM: number;
  durationSec: number;
  coordinates: LatLon[];
}

export interface TransitLeg {
  type: 'transit';
  routeId: string;
  patternId: string;
  shortName: string;
  longName: string;
  headsign: string;
  mode: TransitMode;
  color: string;
  textColor: string;
  fromStop: Stop;
  toStop: Stop;
  stopCount: number;
  intermediateStops: Stop[];
  distanceM: number;
  durationSec: number;
  coordinates: LatLon[];
}

export type RouteLeg = WalkLeg | TransitLeg;

export interface TransitItinerary {
  id: string;
  profile: RoutingProfile;
  profileLabel: string;
  totalDurationSec: number;
  totalWalkM: number;
  transfers: number;
  legs: RouteLeg[];
}

export interface DatasetMetadata {
  builtAt: string;
  stopCount: number;
  routeCount: number;
  patternCount: number;
  transferCount: number;
}
