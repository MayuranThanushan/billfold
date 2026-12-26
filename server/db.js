import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { migrations } from './migrations.js';

const NUMERIC = 1700;
const INT8 = 20;

// Postgres when DATABASE_URL is set, otherwise an embedded Postgres (PGlite).
// Both expose: query(sql, params) -> rows, tx(async (query) => ...), close().
export async function openDb({ url, dataDir } = {}) {
  const db = url ? await openPostgres(url) : await openEmbedded(dataDir);
  await migrate(db);
  return db;
}

async function openPostgres(url) {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(NUMERIC, Number);
  pg.types.setTypeParser(INT8, Number);
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on('error', (err) => console.error('Idle database connection failed:', err.message));
  return {
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    async tx(fn) {
      const client = await pool.connect();
      let broken;
      try {
        await client.query('BEGIN');
        const result = await fn(async (sql, params) => (await client.query(sql, params)).rows);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch((e) => (broken = e));
        throw err;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

async function openEmbedded(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) mkdirSync(dirname(dataDir), { recursive: true });
  const lite = await PGlite.create(dataDir, { parsers: { [NUMERIC]: Number, [INT8]: Number } });
  return {
    query: async (sql, params) => (await lite.query(sql, params)).rows,
    tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows)),
    close: () => lite.close(),
  };
}

async function migrate(db) {
  await db.tx(async (q) => {
    // Two servers starting together (as in a rolling deploy) take turns here.
    await q('SELECT pg_advisory_xact_lock(727001)');
    await q('CREATE TABLE IF NOT EXISTS migrations (id int PRIMARY KEY)');
    const done = new Set((await q('SELECT id FROM migrations')).map((r) => r.id));
    for (const [i, statements] of migrations.entries()) {
      if (done.has(i + 1)) continue;
      for (const sql of statements.split(';').filter((s) => s.trim())) await q(sql);
      await q('INSERT INTO migrations (id) VALUES ($1)', [i + 1]);
    }
  });
}
