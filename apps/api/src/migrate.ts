import { readdirSync, readFileSync } from 'node:fs';
import type { Pool } from 'pg';

const dir = new URL('../migrations/', import.meta.url);

/**
 * Applique les fichiers de migrations/ qui ne l'ont pas encore été.
 * Tout passe dans une seule transaction : si un fichier échoue, rien n'est modifié.
 */
export async function migrate(db: Pool) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Si plusieurs pods démarrent ensemble, un seul migre et les autres attendent.
    await client.query('SELECT pg_advisory_xact_lock(727001)');
    await client.query(
      `CREATE TABLE IF NOT EXISTS migrations (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const { rows } = await client.query<{ name: string }>(
      'SELECT name FROM migrations',
    );
    const done = new Set(rows.map((r) => r.name));
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const name of files) {
      if (done.has(name)) continue;
      await client.query(readFileSync(new URL(name, dir), 'utf8'));
      await client.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
      console.log(`Migration appliquée : ${name}`);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
