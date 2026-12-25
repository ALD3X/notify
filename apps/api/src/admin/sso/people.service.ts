import { Injectable } from '@nestjs/common';
import * as oidc from 'openid-client';
import { Pool, type PoolClient } from 'pg';
import { LOCKS, transaction } from '../../db.js';
import { HistoryService } from '../history.service.js';
import { companyEmail, readGroups, subjectOf } from './claims.js';
import { SsoGroups } from './groups.service.js';
import { refuse } from './sso.js';

/** À qui appartient un compte de l'entreprise. */
@Injectable()
export class SsoPeople {
  constructor(
    private readonly db: Pool,
    private readonly history: HistoryService,
    private readonly groups: SsoGroups,
  ) {}

  /**
   * L'accès de cette personne. Il faut avoir été invité, ou être dans un groupe qui donne un rôle.
   * L'adresse email ne sert qu'à la première connexion : elle est ensuite reconnue à son identifiant.
   */
  async identify(claims: oidc.IDToken): Promise<string> {
    const groups = readGroups(claims);
    if (!groups) await this.groups.tooManyGroups();
    const { email, created, gone } = await transaction(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
      const person = await this.find(tx, claims, groups);
      return { ...person, gone: groups !== null && (await this.groups.syncRoles(tx, person.email, groups)) };
    });
    // Elle n'était venue que par un groupe, qu'elle a quitté : son accès est déjà effacé.
    if (gone) throw refuse('unknown');
    if (created) await this.history.record(email, 'user.group', { target: email });
    return email;
  }

  private async find(tx: PoolClient, claims: oidc.IDToken, groups: string[] | null) {
    const subject = subjectOf(claims);
    const { rows: known } = await tx.query<{ email: string }>(
      'SELECT email FROM users WHERE sso_subject = $1',
      [subject],
    );
    if (known[0]) return { email: known[0].email, created: false };

    const email = companyEmail(claims);
    if (!email) throw refuse('outside');
    const { rows } = await tx.query<{ mine: boolean }>(
      `WITH linked AS (
         UPDATE users SET sso_subject = $2 WHERE email = $1 AND sso_subject IS NULL RETURNING email
       ), used AS (DELETE FROM invitations WHERE email IN (SELECT email FROM linked))
       SELECT EXISTS (SELECT FROM linked) AS mine FROM users WHERE email = $1`,
      [email, subject],
    );
    // L'adresse a changé de main : la nouvelle personne ne doit pas hériter de l'accès.
    if (rows[0] && !rows[0].mine) throw refuse('taken');
    if (rows[0]) return { email, created: false };

    const { rowCount } = await tx.query(
      `INSERT INTO users (email, sso_subject, by_group)
       SELECT $1, $2, true WHERE EXISTS (SELECT FROM sso_groups WHERE group_id = ANY($3))`,
      [email, subject, groups ?? []],
    );
    if (!rowCount) throw refuse('unknown');
    return { email, created: true };
  }
}
