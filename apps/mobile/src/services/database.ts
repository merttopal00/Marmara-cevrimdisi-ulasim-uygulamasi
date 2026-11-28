import { Directory, File, Paths } from 'expo-file-system';
import { Asset } from 'expo-asset';
import * as SQLite from 'expo-sqlite';
import { OfflineRouter, SqlAdapter, TransitStore } from '@marmara/routing-core';

export const DB_FILENAME = 'marmara_transit.sqlite';

export function getSqliteDirectory(): Directory {
  const baseDir = SQLite.defaultDatabaseDirectory ?? `${Paths.document.uri}/SQLite`;
  return new Directory(baseDir);
}

export function getDatabaseFile(): File {
  return new File(getSqliteDirectory(), DB_FILENAME);
}

let activeDb: SQLite.SQLiteDatabase | null = null;
let activeStore: TransitStore | null = null;
let activeRouter: OfflineRouter | null = null;
let initPromise: Promise<{ store: TransitStore; router: OfflineRouter }> | null = null;

async function ensureStarterDatabase(): Promise<void> {
  const sqliteDir = getSqliteDirectory();
  if (!sqliteDir.exists) {
    sqliteDir.create({ intermediates: true, idempotent: true });
  }

  const dbFile = getDatabaseFile();
  if (dbFile.exists && dbFile.size > 1024) {
    return;
  }

  // Copy bundled Marmara SQLite database from app assets for immediate offline use
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const asset = Asset.fromModule(require('../../assets/marmara_transit.sqlite'));
  await asset.downloadAsync();
  if (!asset.localUri) {
    throw new Error('Başlangıç ulaşım veritabanı paketi yüklenemedi.');
  }
  const sourceFile = new File(asset.localUri);
  await sourceFile.copy(dbFile, { overwrite: true });
}

function createExpoSqliteAdapter(db: SQLite.SQLiteDatabase): SqlAdapter {
  return {
    async getAll<T>(sql: string, params: (string | number | null)[] = []): Promise<T[]> {
      return db.getAllAsync<T>(sql, params);
    },
    async getFirst<T>(sql: string, params: (string | number | null)[] = []): Promise<T | null> {
      const row = await db.getFirstAsync<T>(sql, params);
      return row ?? null;
    },
  };
}

export async function getTransitServices(): Promise<{
  store: TransitStore;
  router: OfflineRouter;
}> {
  if (activeStore && activeRouter) {
    return { store: activeStore, router: activeRouter };
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      await ensureStarterDatabase();
      activeDb = await SQLite.openDatabaseAsync(DB_FILENAME, { useNewConnection: true });
      const adapter = createExpoSqliteAdapter(activeDb);
      activeStore = new TransitStore(adapter);
      activeRouter = new OfflineRouter(activeStore);
      return { store: activeStore, router: activeRouter };
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export async function reloadTransitDatabase(): Promise<void> {
  if (activeDb) {
    await activeDb.closeAsync();
    activeDb = null;
  }
  activeStore = null;
  activeRouter = null;
  initPromise = null;
  await getTransitServices();
}
