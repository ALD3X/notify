import { readdirSync, readFileSync } from 'node:fs';
import type { Pool } from 'pg';
import { LOCKS, transaction } from './db.js';

const dir = new URL('../migrations/', import.meta.url);

/**
 * Applique les fichiers de migrations/ qui ne l'ont pas encore été.
 * Tout passe dans une seule transaction : si un fichier échoue, rien n'est modifié.
 */
export async function migrate(db: Pool) {
  await transaction(db, async (tx) => {
    // Si plusieurs pods démarrent ensemble, un seul migre et les autres attendent.
    await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.migrate]);
    await tx.query(
      `CREATE TABLE IF NOT EXISTS migrations (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const { rows } = await tx.query<{ name: string }>('SELECT name FROM migrations');
    const done = new Set(rows.map((r) => r.name));
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const name of files) {
      if (done.has(name)) continue;
      await tx.query(readFileSync(new URL(name, dir), 'utf8'));
      await tx.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
      console.log(`Migration appliquée : ${name}`);
    }
  });
}
