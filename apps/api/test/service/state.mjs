import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

export const adminDb = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const dbName = `test_${randomUUID().replaceAll('-', '')}`;
export const secrets = mkdtempSync(join(tmpdir(), 'notify-'));

export let app, base, db, services;
/** Remplis au démarrage. */
export function setState(state) {
  ({ app, base, db, services } = state);
}
