import type { Pool } from 'pg';
import { totpOwner } from './admin/two-factor.service.js';
import { SecretBox } from './secret-box.js';

/** Chaque secret gardé en base : sa table, sa clé, sa colonne, et le nom qui le scelle. */
const SECRETS: [name: string, table: string, id: string, column: string, owner: string | ((id: string) => string)][] = [
  ['clé Firebase', 'firebase_keys', 'app_id', 'private_key', (app) => app],
  ['secret de Microsoft 365', 'microsoft', 'only_row', 'secret', 'microsoft 365'],
  ["secret de la connexion d'entreprise", 'sso', 'state', 'secret', 'compte entreprise'],
  ["salon d'alerte", 'alert_channels', 'id', 'url', (id) => id],
  ['clé Web Push des alertes', 'settings', 'only_row', 'push_private_key', 'web-push'],
  ['double authentification', 'users', 'email', 'totp_secret', totpOwner],
  ['double authentification en cours', 'users', 'email', 'totp_pending', totpOwner],
];

export interface Rekeyed {
  changed: number;
  /** Ce qu'aucune clé n'ouvre, à déposer de nouveau. Sans nommer une personne. */
  lost: string[];
}

/** Chiffre avec ENCRYPTION_KEY ce qui l'était encore avec ENCRYPTION_KEY_OLD. */
export async function rekey(db: Pool): Promise<Rekeyed> {
  const box = SecretBox.fromEnv();
  if (!box) throw new Error('ENCRYPTION_KEY doit être définie');
  const result: Rekeyed = { changed: 0, lost: [] };
  for (const [name, table, id, column, owner] of SECRETS) {
    const { rows } = await db.query<{ id: string; sealed: Buffer }>(
      `SELECT ${id}::text AS id, ${column} AS sealed FROM ${table} WHERE ${column} IS NOT NULL`,
    );
    for (const { id: key, sealed } of rows) {
      const seal = typeof owner === 'string' ? owner : owner(key);
      if (box.isCurrent(sealed, seal)) continue;
      let secret: string;
      try {
        secret = box.open(sealed, seal);
      } catch {
        if (!result.lost.includes(name)) result.lost.push(name);
        continue;
      }
      // Si une personne vient de le remplacer, le sien est déjà à la nouvelle clé.
      const { rowCount } = await db.query(
        `UPDATE ${table} SET ${column} = $2 WHERE ${id}::text = $1 AND ${column} = $3`,
        [key, box.seal(secret, seal), sealed],
      );
      result.changed += rowCount ?? 0;
    }
  }
  return result;
}
