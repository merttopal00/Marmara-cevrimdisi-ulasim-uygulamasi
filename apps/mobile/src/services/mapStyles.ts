export type MapVisualMode = 'satellite' | 'street' | 'schematic';

export interface OfflineRegionPreset {
  id: string;
  title: string;
  subtitle: string;
  // [west, south, east, north]
  bbox: [number, number, number, number];
  minZoom: number;
  maxZoom: number;
  estSizeLabel: string;
}

export const OFFLINE_REGION_PRESETS: OfflineRegionPreset[] = [
  {
    id: 'istanbul-sat-overview',
    title: 'İstanbul Uydu + Harita (Genel)',
    subtitle: 'Tüm İstanbul ilçeleri, boğaz ve ana arterler (z8–z13)',
    bbox: [28.45, 40.82, 29.45, 41.28],
    minZoom: 8,
    maxZoom: 13,
    estSizeLabel: '~85 MB',
  },
  {
    id: 'kocaeli-sat-overview',
    title: 'Kocaeli Uydu + Harita (Genel)',
    subtitle: 'Gebze, Körfez, Derince, İzmit ve Umuttepe koridoru (z8–z13)',
    bbox: [29.30, 40.68, 30.15, 40.92],
    minZoom: 8,
    maxZoom: 13,
    estSizeLabel: '~55 MB',
  },
  {
    id: 'istanbul-hubs-hd',
    title: 'İstanbul Merkezler Yüksek Detay',
    subtitle: 'Kadıköy, Taksim, Beşiktaş, Üsküdar, Eminönü (z12–z15)',
    bbox: [28.93, 40.97, 29.06, 41.07],
    minZoom: 12,
    maxZoom: 15,
    estSizeLabel: '~95 MB',
  },
  {
    id: 'izmit-center-hd',
    title: 'İzmit & Gebze Merkez Yüksek Detay',
    subtitle: 'İzmit Gar, Sekapark, Kent Meydanı, Otogar, Gebze (z12–z15)',
    bbox: [29.88, 40.74, 29.99, 40.83],
    minZoom: 12,
    maxZoom: 15,
    estSizeLabel: '~45 MB',
  },
];

export const SATELLITE_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export const STREET_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function buildSatelliteMapLibreStyle(pmtilesUri?: string): string {
  const sources: Record<string, unknown> = {
    esri_satellite: {
      type: 'raster',
      tiles: [SATELLITE_TILE_URL],
      tileSize: 256,
      maxzoom: 18,
      attribution: 'Esri World Imagery',
    },
  };

  const layers: Array<Record<string, unknown>> = [
    { id: 'bg', type: 'background', paint: { 'background-color': '#0B1320' } },
    {
      id: 'satellite-layer',
      type: 'raster',
      source: 'esri_satellite',
      paint: { 'raster-opacity': 1 },
    },
  ];

  if (pmtilesUri) {
    sources.marmara_vec = {
      type: 'vector',
      url: `pmtiles://${pmtilesUri}`,
    };
    layers.push({
      id: 'roads-overlay',
      type: 'line',
      source: 'marmara_vec',
      'source-layer': 'roads',
      paint: {
        'line-color': 'rgba(255, 255, 255, 0.45)',
        'line-width': 1.1,
      },
    });
  }

  return JSON.stringify({ version: 8, sources, layers });
}

export function buildStreetMapLibreStyle(pmtilesUri?: string): string {
  if (pmtilesUri) {
    return JSON.stringify({
      version: 8,
      sources: {
        marmara: {
          type: 'vector',
          url: `pmtiles://${pmtilesUri}`,
        },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#EEF2F6' } },
        {
          id: 'water',
          type: 'fill',
          source: 'marmara',
          'source-layer': 'water',
          paint: { 'fill-color': '#CBE3F7' },
        },
        {
          id: 'roads',
          type: 'line',
          source: 'marmara',
          'source-layer': 'roads',
          paint: { 'line-color': '#CBD5E1', 'line-width': 1.2 },
        },
      ],
    });
  }

  return JSON.stringify({
    version: 8,
    sources: {
      osm_raster: {
        type: 'raster',
        tiles: [STREET_TILE_URL],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'OpenStreetMap',
      },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#EEF2F6' } },
      { id: 'osm-layer', type: 'raster', source: 'osm_raster' },
    ],
  });
}
