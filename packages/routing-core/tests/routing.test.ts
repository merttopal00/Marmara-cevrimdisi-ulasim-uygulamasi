import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { OfflineRouter, SqlAdapter, TransitStore } from '../src';

// Node 24 built-in SQLite (no native compilation required)
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (file: string, opts?: { readOnly?: boolean }) => {
    prepare(sql: string): {
      all(...params: unknown[]): Record<string, unknown>[];
      get(...params: unknown[]): Record<string, unknown> | undefined;
    };
    close(): void;
  };
};

function createNodeSqliteAdapter(dbPath: string): { adapter: SqlAdapter; close: () => void } {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  return {
    adapter: {
      async getAll<T>(sql: string, params: (string | number | null)[] = []): Promise<T[]> {
        return db.prepare(sql).all(...params) as T[];
      },
      async getFirst<T>(sql: string, params: (string | number | null)[] = []): Promise<T | null> {
        return (db.prepare(sql).get(...params) as T | undefined) ?? null;
      },
    },
    close: () => db.close(),
  };
}

const DB_PATH = [
  path.resolve(__dirname, '../../../../etl/dist/marmara_transit.sqlite'),
  path.resolve(__dirname, '../../../etl/dist/marmara_transit.sqlite'),
].find((p) => fs.existsSync(p))!;

test('offline nearby stops, Turkish search, and route details work on SQLite bundle', async () => {
  const { adapter, close } = createNodeSqliteAdapter(DB_PATH);
  try {
    const store = new TransitStore(adapter);

    const meta = await store.getMetadata();
    assert.ok(meta.stopCount >= 35);
    assert.ok(meta.routeCount >= 14);

    // 1. GPS lookup near Kadıköy Rıhtım
    const nearby = await store.findNearbyStops(40.9912, 29.0231, 900, 10);
    assert.ok(nearby.length >= 1);
    assert.ok(
      nearby.some((n) => n.routes.some((r) => r.mode === 'metro' || r.mode === 'ferry' || r.mode === 'bus')),
    );

    // 2. Turkish-folded FTS5 search
    const searchKadikoy = await store.search('kadikoy');
    assert.ok(searchKadikoy.stops.some((s) => s.name.toLowerCase().includes('kadıköy') || s.name.toLowerCase().includes('kadiköy')));

    const searchAkcaray = await store.search('akcaray');
    assert.ok(searchAkcaray.routes.some((r) => r.mode === 'tram' && r.city === 'kocaeli'));

    // 3. Route detail with bidirectional stops and geometry
    const marmaraySearch = await store.search('Marmaray');
    const marmarayRoute = marmaraySearch.routes.find((r) => r.mode === 'marmaray');
    assert.ok(marmarayRoute, 'Expected a Marmaray route in bundle');
    const detail = await store.getRouteDetail(marmarayRoute.id);
    assert.ok(detail);
    if (!detail) throw new Error('Expected route detail');
    assert.ok(detail.patterns.length >= 1);
    assert.ok(detail.patterns[0].stops.length >= 5);
    assert.ok(detail.patterns[0].coordinates.length >= 5);
  } finally {
    close();
  }
});

test('offline multimodal router plans Istanbul intra-city and Kocaeli->Istanbul cross-city routes', async () => {
  const { adapter, close } = createNodeSqliteAdapter(DB_PATH);
  try {
    const store = new TransitStore(adapter);
    const router = new OfflineRouter(store);

    // Kadıköy -> Beşiktaş via GPS coordinates
    const kdkBsk = await router.planRoutes(
      { kind: 'coords', lat: 40.9909, lon: 29.0227, label: 'Kadıköy' },
      { kind: 'coords', lat: 41.0419, lon: 29.0067, label: 'Beşiktaş' },
    );
    assert.ok(kdkBsk.length >= 1, 'Expected Kadikoy -> Besiktas route');
    assert.ok(kdkBsk[0].legs.some((l) => l.type === 'transit'));

    // İzmit Gar (Kocaeli) -> Taksim (Istanbul) cross-city multimodal route
    const izmitTaksim = await router.planRoutes(
      { kind: 'coords', lat: 40.7634, lon: 29.9255, label: 'İzmit Gar' },
      { kind: 'coords', lat: 41.0369, lon: 28.985, label: 'Taksim' },
    );
    assert.ok(izmitTaksim.length >= 1, 'Expected at least one Izmit -> Taksim itinerary');
    const transitLegs = izmitTaksim[0].legs.filter((l) => l.type === 'transit');
    assert.ok(transitLegs.length >= 2);

    // Şişli -> Gebze Marmaray
    const sisliGebze = await router.planRoutes(
      { kind: 'coords', lat: 41.0635, lon: 28.9925, label: 'Şişli Konumum' },
      { kind: 'coords', lat: 40.7834, lon: 29.4094, label: 'Gebze İstasyon' },
    );
    assert.ok(sisliGebze.length >= 1, 'Expected Sisli -> Gebze itinerary');
  } finally {
    close();
  }
});
