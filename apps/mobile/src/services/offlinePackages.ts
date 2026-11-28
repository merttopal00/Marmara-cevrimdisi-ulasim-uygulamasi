import { Directory, File, Paths } from 'expo-file-system';
import { getDatabaseFile, reloadTransitDatabase } from './database';

export function getOfflineDirectory(): Directory {
  return new Directory(Paths.document, 'offline_packs');
}

export function getMapPmtilesFile(): File {
  return new File(getOfflineDirectory(), 'marmara_map.pmtiles');
}

export const MAP_PMTILES_URI = getMapPmtilesFile().uri;

export interface OfflinePackStatus {
  transitDbExists: boolean;
  transitDbBytes: number;
  mapPackExists: boolean;
  mapPackBytes: number;
}

export async function getOfflinePackStatus(): Promise<OfflinePackStatus> {
  const dbFile = getDatabaseFile();
  const mapFile = getMapPmtilesFile();

  return {
    transitDbExists: dbFile.exists,
    transitDbBytes: dbFile.exists ? dbFile.size : 0,
    mapPackExists: mapFile.exists,
    mapPackBytes: mapFile.exists ? mapFile.size : 0,
  };
}

export async function downloadTransitDatabase(
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const dbFile = getDatabaseFile();
  const parent = dbFile.parentDirectory;
  if (!parent.exists) {
    parent.create({ intermediates: true, idempotent: true });
  }
  const tmpFile = new File(parent, `${dbFile.name}.download`);
  if (tmpFile.exists) tmpFile.delete();

  const task = File.createDownloadTask(url, tmpFile, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (onProgress && totalBytes > 0) {
        onProgress(bytesWritten / totalBytes);
      }
    },
  });
  await task.downloadAsync();
  if (dbFile.exists) dbFile.delete();
  await tmpFile.move(dbFile);
  await reloadTransitDatabase();
}

export async function downloadOfflineMapPack(
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const dir = getOfflineDirectory();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  const mapFile = getMapPmtilesFile();
  const tmpFile = new File(dir, `${mapFile.name}.download`);
  if (tmpFile.exists) tmpFile.delete();

  const task = File.createDownloadTask(url, tmpFile, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (onProgress && totalBytes > 0) {
        onProgress(bytesWritten / totalBytes);
      }
    },
  });
  await task.downloadAsync();
  if (mapFile.exists) mapFile.delete();
  await tmpFile.move(mapFile);
}

export async function deleteOfflineMapPack(): Promise<void> {
  const mapFile = getMapPmtilesFile();
  if (mapFile.exists) {
    mapFile.delete();
  }
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
