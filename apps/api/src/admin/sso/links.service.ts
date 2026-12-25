import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { SecretBox } from '../../secret-box.js';
import { OWNER, type Provider, type SsoLink, type State } from './sso.js';

/** Les réglages déposés, et leur secret. */
@Injectable()
export class SsoLinks {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly db: Pool) {}

  /** Sans ENCRYPTION_KEY, le dashboard ne peut pas garder de secret. */
  get canSave() {
    return this.box !== null;
  }

  // --- Réglages ---

  async links(): Promise<Record<State, SsoLink | null>> {
    const { rows } = await this.db.query<SsoLink & { state: State }>(
      `SELECT state, issuer, client_id AS "clientId", name, required,
         to_char(expires_on, 'YYYY-MM-DD') AS "expiresOn", tested_at AS "testedAt",
         saved_at AS "savedAt", saved_by AS "savedBy"
       FROM sso`,
    );
    const of = (wanted: State) => {
      const row = rows.find(({ state }) => state === wanted);
      if (!row) return null;
      const { state, ...link } = row;
      return link;
    };
    return { live: of('live'), draft: of('draft') };
  }

  /** Cette personne s'est déjà connectée avec ce compte. */
  async linked(email: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'SELECT FROM users WHERE email = $1 AND sso_subject IS NOT NULL',
      [email],
    );
    return Boolean(rowCount);
  }

  /** Les personnes qui ne pourraient plus entrer sans ce compte. */
  async withoutPassword(): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM users
       WHERE password_hash IS NULL AND (sso_subject IS NOT NULL OR last_login_at IS NOT NULL)`,
    );
    return rows[0].count;
  }

  /** Le secret déjà déposé pour ce compte, d'abord celui qui attend son essai. */
  async savedSecret(issuer: string, clientId: string) {
    for (const state of ['draft', 'live'] as const) {
      const saved = await this.provider(state);
      if (saved?.issuer === issuer && saved.clientId === clientId) {
        try {
          return { state, secret: this.open(saved) };
        } catch {
          break; // ENCRYPTION_KEY a changé
        }
      }
    }
    throw new BadRequestException('Collez le secret client.');
  }

  /** Relu à chaque connexion : un nouveau secret sert aussitôt, sur tous les serveurs. */
  async provider(state: State): Promise<Provider | null> {
    const { rows } = await this.db.query<Provider>(
      'SELECT issuer, client_id AS "clientId", secret AS sealed FROM sso WHERE state = $1',
      [state],
    );
    return rows[0] ?? null;
  }

  open({ sealed }: Provider): string {
    try {
      return this.box!.open(sealed, OWNER);
    } catch {
      throw new Error('le secret est illisible, car ENCRYPTION_KEY a changé');
    }
  }
}
