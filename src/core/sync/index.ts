'use client';
import { synchronize } from '@nozbe/watermelondb/sync';
import { Database, type Model, type TableName } from '@nozbe/watermelondb';

// Satu sync dalam satu waktu — mencegah dua sync paralel membuat record yang sama
// tercatat sebagai "created" dua kali.
let inFlight: Promise<void> | null = null;

// Backfill satu kali setiap schema lokal naik: tabel baru diisi penuh, tabel lama
// yang dapat kolom baru dikirim ulang (server membagi created/updated).
const BACKFILLS: Record<number, { newTables: string[]; refillTables: string[] }> = {
  7: {
    newTables: ['unit_conversions', 'price_tiers'],
    refillTables: ['products'],
  },
  8: {
    newTables: [],
    refillTables: ['products'],
  },
  9: {
    newTables: [],
    refillTables: ['products'],
  },
};
const BACKFILL_KEY = 'syncBackfillVersion';

export function syncDatabase(db: Database): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = runSync(db).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runSync(db: Database): Promise<void> {
  const schemaVersion = db.schema.version;
  const backfill = BACKFILLS[schemaVersion];
  const needsBackfill =
    !!backfill && localStorage.getItem(BACKFILL_KEY) !== String(schemaVersion);
  // Tabel baru hanya dikirim sebagai created jika memang belum ada isinya lokal
  const emptyNewTables = backfill
    ? await getEmptyTables(db, backfill.newTables)
    : [];

  await synchronize({
    database: db,
    pullChanges: async ({ lastPulledAt }) => {
      const token = localStorage.getItem('deviceToken') || '';
      const params = new URLSearchParams({ lastPulledAt: String(lastPulledAt ?? 0) });
      if (needsBackfill && backfill) {
        if (emptyNewTables.length > 0) {
          params.set('newTables', emptyNewTables.join(','));
        }
        if (backfill.refillTables.length > 0) {
          params.set('refillTables', backfill.refillTables.join(','));
        }
      }
      const response = await fetch(`/api/sync?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        throw new Error('Sync pull failed: ' + response.statusText);
      }
      const json = await response.json();
      return {
        changes: json.changes,
        timestamp: json.timestamp,
      };
    },
    pushChanges: async ({ changes, lastPulledAt }) => {
      const token = localStorage.getItem('deviceToken') || '';
      const response = await fetch('/api/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ changes, lastPulledAt }),
      });
      if (!response.ok) {
        throw new Error('Sync push failed: ' + response.statusText);
      }
    },
  });

  // Hanya tandai selesai setelah sync sukses (timestamp ikut tersimpan)
  if (needsBackfill) localStorage.setItem(BACKFILL_KEY, String(schemaVersion));
}

async function getEmptyTables(db: Database, tables: string[]): Promise<string[]> {
  const empty: string[] = [];
  for (const table of tables) {
    try {
      const count = await db
        .collections.get(table as TableName<Model>)
        .query()
        .fetchCount();
      if (count === 0) empty.push(table);
    } catch {
      // Tabel tidak ada / belum termigrasi → anggap perlu backfill
      empty.push(table);
    }
  }
  return empty;
}
