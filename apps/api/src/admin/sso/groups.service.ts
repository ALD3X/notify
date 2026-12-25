import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { AlertsService } from '../../alerts/alerts.service.js';
import { LOCKS, transaction } from '../../db.js';
import type { SsoGroup } from './sso.js';

/** Les groupes de l'entreprise qui donnent un rôle. */
@Injectable()
export class SsoGroups {
  constructor(
    private readonly db: Pool,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Donne les rôles de ses groupes, et retire ceux des groupes quittés. Renvoie vrai si elle n'a
   * plus aucun accès.
   */
  async syncRoles(tx: PoolClient, email: string, groups: string[]): Promise<boolean> {
    const wanted = 'SELECT role_id FROM sso_groups WHERE group_id = ANY($2)';
    await tx.query(
      `DELETE FROM user_roles WHERE email = $1 AND by_group AND role_id NOT IN (${wanted})`,
      [email, groups],
    );
    await tx.query(
      `INSERT INTO user_roles (email, role_id, by_group) SELECT DISTINCT $1, role_id, true
       FROM sso_groups WHERE group_id = ANY($2) ON CONFLICT DO NOTHING`,
      [email, groups],
    );
    const { rowCount } = await tx.query(
      `DELETE FROM users WHERE email = $1 AND by_group AND password_hash IS NULL
         AND NOT EXISTS (SELECT FROM user_roles WHERE email = $1)`,
      [email],
    );
    return Boolean(rowCount);
  }

  /** Microsoft n'envoie plus la liste au-delà de 200 groupes. Les rôles restent alors tels quels. */
  async tooManyGroups() {
    const { rowCount } = await this.db.query('SELECT FROM sso_groups LIMIT 1');
    if (!rowCount) return;
    await this.alerts.found({
      app: null,
      key: 'sso-groups',
      level: 'warn',
      title: "Les groupes d'une personne ne sont pas lus",
      detail:
        "Elle en a trop pour que Microsoft les envoie, donc ses rôles n'ont pas changé. Dans Entra, choisissez « Groupes affectés à l'application » dans la configuration du jeton.",
    });
  }

  /** Les groupes qui donnent un rôle. */
  async groups(): Promise<SsoGroup[]> {
    const { rows } = await this.db.query<SsoGroup>(
      'SELECT group_id AS "group", name, role_id AS role FROM sso_groups ORDER BY lower(name), group_id',
    );
    return rows;
  }

  async saveGroups(groups: SsoGroup[]) {
    const unique = new Set(groups.map(({ group, role }) => `${group} ${role}`));
    if (unique.size < groups.length) {
      throw new BadRequestException('Le même groupe donne deux fois le même rôle.');
    }
    await transaction(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
      await tx.query('DELETE FROM sso_groups');
      const { rowCount } = await tx.query(
        `INSERT INTO sso_groups (group_id, role_id, name)
         SELECT g."group", r.id, g.name FROM json_to_recordset($1) AS g ("group" text, name text, role uuid)
         JOIN roles r ON r.id = g.role`,
        [JSON.stringify(groups)],
      );
      if (rowCount !== groups.length) throw new BadRequestException("Un de ces rôles n'existe plus.");
    });
  }
}
