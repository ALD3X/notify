import type { Pool, PoolClient } from 'pg';

/** Verrous consultatifs de Postgres : un numéro par tâche à ne pas faire à plusieurs. */
export const LOCKS = { migrate: 727001, accounts: 727002, dispatch: 727003, watch: 727004, rekey: 727005 };

/** Tout est écrit, ou rien. */
export async function transaction<T>(
  db: Pool,
  work: (tx: PoolClient) => Promise<T>,
): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query('BEGIN');
    const result = await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch (e) {
    await tx.query('ROLLBACK');
    throw e;
  } finally {
    tx.release();
  }
}

/** Fait le travail sur un seul serveur à la fois. Les autres passent leur tour. */
export async function alone(db: Pool, lock: number, work: () => Promise<void>) {
  // Le verrou dure le temps de cette transaction, qui n'écrit rien elle-même.
  await transaction(db, async (tx) => {
    const { rows } = await tx.query<{ mine: boolean }>(
      'SELECT pg_try_advisory_xact_lock($1) AS mine',
      [lock],
    );
    if (rows[0].mine) await work();
  });
}
