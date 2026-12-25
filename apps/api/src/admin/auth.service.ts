import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Pool } from 'pg';
import { Access, type Permission } from './access.js';
import type { Account } from './auth/account.js';
import { PasswordsService } from './auth/passwords.service.js';
import { hash, newToken } from './auth/token.js';

export const SESSION_DAYS = 7;

@Injectable()
export class AuthService {
  constructor(
    private readonly db: Pool,
    private readonly passwords: PasswordsService,
  ) {}

  async login(rawEmail: string, password: string) {
    await this.passwords.requirePasswords();
    const email = rawEmail.toLowerCase();
    if (!(await this.passwords.verify(email, password))) throw new UnauthorizedException();
    return this.openSession(email);
  }

  async logout(token: string) {
    await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [
      hash(token),
    ]);
  }

  /** La personne connectée avec ce jeton et ses droits, ou null si la session est finie. */
  async accountOf(token: string): Promise<Account | null> {
    const { rows } = await this.db.query<{
      email: string;
      password: boolean;
      admin: boolean;
      permissions: Permission[];
    }>(
      `SELECT s.email, bool_and(u.password_hash IS NOT NULL) AS password,
         COALESCE(bool_or(r.admin), false) AS admin,
         COALESCE(jsonb_agg(jsonb_build_object('app', p.app_id, 'read', p.can_read,
           'write', p.can_write, 'delete', p.can_delete)) FILTER (WHERE p.role_id IS NOT NULL),
           '[]') AS permissions
       FROM sessions s JOIN users u ON u.email = s.email
       LEFT JOIN user_roles ur ON ur.email = s.email
       LEFT JOIN roles r ON r.id = ur.role_id
       LEFT JOIN permissions p ON p.role_id = r.id
       WHERE s.token_hash = $1 AND s.expires_at > now()
       GROUP BY s.email`,
      [hash(token)],
    );
    if (!rows[0]) return null;
    const { admin, permissions, ...account } = rows[0];
    return { ...account, access: new Access(admin, permissions) };
  }

  async openSession(email: string, days = SESSION_DAYS) {
    const { token, hash } = newToken();
    await this.db.query(
      `INSERT INTO sessions (token_hash, email, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [hash, email, days],
    );
    await this.db.query('UPDATE users SET last_login_at = now() WHERE email = $1', [email]);
    return { token, maxAge: days * 24 * 3600 };
  }
}
