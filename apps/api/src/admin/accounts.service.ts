import { ConflictException, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { type Invitation, INVITATION_DAYS, noUser, type User } from './accounts/account.js';
import { AccessChanges } from './accounts/changes.service.js';
import { newToken } from './auth/token.js';

/** Les personnes qui ont accès au dashboard, et leurs rôles. */
@Injectable()
export class AccountsService {
  constructor(
    private readonly db: Pool,
    private readonly changes: AccessChanges,
  ) {}

  async users(): Promise<User[]> {
    const { rows } = await this.db.query<User>(
      // Changer de fournisseur délie les comptes : qui est déjà venu n'est pas pour autant nouveau.
      `SELECT u.email, u.password_hash IS NOT NULL OR u.sso_subject IS NOT NULL
           OR (u.last_login_at IS NOT NULL AND i.email IS NULL) AS active,
         u.sso_subject IS NOT NULL AS sso,
         i.expires_at AS "invitedUntil", u.last_login_at AS "lastLoginAt",
         ARRAY(SELECT role_id::text FROM user_roles ur WHERE ur.email = u.email) AS roles,
         ARRAY(SELECT role_id::text FROM user_roles ur WHERE ur.email = u.email AND ur.by_group)
           AS "groupRoles"
       FROM users u LEFT JOIN invitations i USING (email)
       ORDER BY u.email`,
    );
    return rows;
  }

  invite(author: string, email: string, roles: string[]): Promise<Invitation> {
    return this.changes.change(author, async (tx) => {
      const { rowCount } = await tx.query(
        'INSERT INTO users (email) VALUES ($1) ON CONFLICT DO NOTHING',
        [email],
      );
      if (!rowCount) throw new ConflictException(`${email} a déjà un accès.`);
      await this.assign(tx, email, roles);
      return this.newInvitation(tx, email);
    });
  }

  setRoles(author: string, email: string, roles: string[]) {
    return this.changes.change(author, async (tx) => {
      const { rowCount } = await tx.query('SELECT 1 FROM users WHERE email = $1', [email]);
      if (!rowCount) throw noUser(email);
      await this.assign(tx, email, roles);
    });
  }

  /**
   * L'ancien mot de passe cesse de fonctionner, et la personne est déconnectée partout. Son
   * compte d'entreprise se relie de nouveau à sa prochaine connexion.
   */
  reset(author: string, email: string): Promise<Invitation> {
    if (author === email) {
      throw new ConflictException('Changez votre mot de passe depuis la page « Mon compte ».');
    }
    return this.changes.change(author, async (tx) => {
      const { rowCount } = await tx.query(
        'UPDATE users SET password_hash = NULL, sso_subject = NULL WHERE email = $1',
        [email],
      );
      if (!rowCount) throw noUser(email);
      await tx.query('DELETE FROM sessions WHERE email = $1', [email]);
      return this.newInvitation(tx, email);
    });
  }

  removeUser(author: string, email: string) {
    return this.changes.change(author, async (tx) => {
      const { rowCount } = await tx.query('DELETE FROM users WHERE email = $1', [email]);
      if (!rowCount) throw noUser(email);
    });
  }

  /** Les rôles donnés à la main. Ceux d'un groupe changent avec lui, chez le fournisseur. */
  private async assign(tx: PoolClient, email: string, roles: string[]) {
    await tx.query('DELETE FROM user_roles WHERE email = $1 AND NOT by_group', [email]);
    await tx.query(
      `INSERT INTO user_roles (email, role_id) SELECT $1, id FROM roles WHERE id = ANY($2)
       ON CONFLICT DO NOTHING`,
      [email, roles],
    );
  }

  private async newInvitation(tx: PoolClient, email: string): Promise<Invitation> {
    const { token, hash } = newToken();
    const { rows } = await tx.query<{ expiresAt: Date }>(
      `INSERT INTO invitations (email, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))
       ON CONFLICT (email) DO UPDATE
         SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at
       RETURNING expires_at AS "expiresAt"`,
      [email, hash, INVITATION_DAYS],
    );
    return { token, ...rows[0] };
  }
}
