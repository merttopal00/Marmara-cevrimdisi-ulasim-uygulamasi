import { NativeModules } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import {
  buildSatelliteMapLibreStyle,
  OFFLINE_REGION_PRESETS,
  OfflineRegionPreset,
  SATELLITE_TILE_URL,
} from './mapStyles';

export interface NativeOfflinePackSummary {
  name: string;
  percentage: number;
  completedTileCount: number;
  completedBytes: number;
  state: string;
}

export function getNativeMapLibre(): any | null {
  // Prevent Expo Go from invoking MapLibre's top-level native check when MLRNModule isn't registered
  if (!NativeModules?.MLRNModule) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@maplibre/maplibre-react-native');
    return mod?.default ?? mod;
  } catch {
    return null;
  }
}

export function getSatelliteCacheDir(): Directory {
  return new Directory(Paths.document, 'sat_tiles');
}

export function getCachedSatelliteTileFile(z: number, x: number, y: number): File {
  return new File(getSatelliteCacheDir(), `${z}_${x}_${y}.jpg`);
}

export function getSatelliteTileUri(z: number, x: number, y: number): string {
  const cached = getCachedSatelliteTileFile(z, x, y);
  if (cached.exists && cached.size > 100) {
    return cached.uri;
  }
  return SATELLITE_TILE_URL.replace('{z}', String(z))
    .replace('{y}', String(y))
    .replace('{x}', String(x));
}

function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, z));
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z),
  );
}

export function countTilesForPreset(preset: OfflineRegionPreset): number {
  const [west, south, east, north] = preset.bbox;
  let total = 0;
  for (let z = preset.minZoom; z <= preset.maxZoom; z++) {
    const x0 = lonToTileX(west, z);
    const x1 = lonToTileX(east, z);
    const y0 = latToTileY(north, z);
    const y1 = latToTileY(south, z);
    total += (Math.abs(x1 - x0) + 1) * (Math.abs(y1 - y0) + 1);
  }
  return total;
}

export async function listNativeOfflinePacks(): Promise<NativeOfflinePackSummary[]> {
  const ml = getNativeMapLibre();
  if (!ml?.OfflineManager) return [];

  try {
    const packs = await ml.OfflineManager.getPacks();
    const results: NativeOfflinePackSummary[] = [];
    for (const pack of packs) {
      const status = await pack.status();
      results.push({
        name: pack.name ?? 'Bölge',
        percentage: Number(status?.percentage ?? 0),
        completedTileCount: Number(status?.completedTileCount ?? 0),
        completedBytes: Number(status?.completedTileSize ?? 0),
        state: String(status?.state ?? 'unknown'),
      });
    }
    return results;
  } catch {
    return [];
  }
}

export async function downloadSatelliteRegionPack(
  preset: OfflineRegionPreset,
  onProgress?: (fraction: number, detail: string) => void,
): Promise<'native' | 'tile-cache'> {
  const ml = getNativeMapLibre();
  if (ml?.OfflineManager) {
    const [west, south, east, north] = preset.bbox;
    // MapLibre expects styleURL; write temporary style file in document dir
    const styleFile = new File(Paths.document, `sat_style_${preset.id}.json`);
    styleFile.create({ intermediates: true, overwrite: true });
    styleFile.write(buildSatelliteMapLibreStyle());

    return new Promise<'native'>((resolve, reject) => {
      ml.OfflineManager.createPack(
        {
          name: preset.id,
          styleURL: styleFile.uri,
          bounds: [
            [east, north],
            [west, south],
          ],
          minZoom: preset.minZoom,
          maxZoom: preset.maxZoom,
        },
        (_region: any, status: any) => {
          const pct = Number(status?.percentage ?? 0);
          onProgress?.(pct / 100, `%${pct.toFixed(0)} (${status?.completedTileCount ?? 0} karo)`);
          if (pct >= 100) {
            resolve('native');
          }
        },
        (_region: any, err: any) => {
          reject(new Error(err?.message ?? 'Çevrimdışı uydu paketi indirilemedi.'));
        },
      ).catch(reject);
    });
  }

  // Expo Go fallback: pre-download z9..z12 tiles locally into sat_tiles/
  const dir = getSatelliteCacheDir();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  const [west, south, east, north] = preset.bbox;
  const maxFallbackZoom = Math.min(preset.maxZoom, 12);
  const queue: Array<{ z: number; x: number; y: number }> = [];
  for (let z = Math.max(8, preset.minZoom); z <= maxFallbackZoom; z++) {
    const x0 = lonToTileX(west, z);
    const x1 = lonToTileX(east, z);
    const y0 = latToTileY(north, z);
    const y1 = latToTileY(south, z);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        queue.push({ z, x, y });
      }
    }
  }

  let done = 0;
  for (const t of queue) {
    const target = getCachedSatelliteTileFile(t.z, t.x, t.y);
    if (!target.exists || target.size <= 100) {
      const url = SATELLITE_TILE_URL.replace('{z}', String(t.z))
        .replace('{y}', String(t.y))
        .replace('{x}', String(t.x));
      await File.downloadFileAsync(url, target, { idempotent: true });
    }
    done++;
    onProgress?.(done / Math.max(1, queue.length), `${done}/${queue.length} uydu karosu`);
  }
  return 'tile-cache';
}

export async function clearSatelliteTileCache(): Promise<void> {
  const ml = getNativeMapLibre();
  if (ml?.OfflineManager) {
    for (const p of OFFLINE_REGION_PRESETS) {
      try {
        await ml.OfflineManager.deletePack(p.id);
      } catch {
        // ignore missing pack
      }
    }
  }
  const dir = getSatelliteCacheDir();
  if (dir.exists) {
    dir.delete();
  }
}

export function getSatelliteCacheStats(): { fileCount: number; totalBytes: number } {
  const dir = getSatelliteCacheDir();
  if (!dir.exists) return { fileCount: 0, totalBytes: 0 };
  const items = dir.list();
  let totalBytes = 0;
  let fileCount = 0;
  for (const item of items) {
    if (item instanceof File) {
      fileCount++;
      totalBytes += item.size;
    }
  }
  return { fileCount, totalBytes };
}
