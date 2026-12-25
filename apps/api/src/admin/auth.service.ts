import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { Access, type Permission } from './access.js';
import { hashPassword, verifyPassword } from './password.js';
import type { Session } from './session.js';

const SESSION_DAYS = 7;
const MAX_ATTEMPTS = 10; // par email, sur 15 minutes

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Un jeton impossible à deviner, et l'empreinte qui suffit à le reconnaître. */
export function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hash(token) };
}

export interface Account {
  email: string;
  /** Faux si elle ne se connecte qu'avec le compte de l'entreprise. */
  password: boolean;
  access: Access;
}

@Injectable()
export class AuthService {
  // Comparé quand l'email est inconnu, pour que la durée de réponse ne le révèle pas.
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(private readonly db: Pool) {}

  /** Faux si l'entreprise impose son propre compte, et sa double authentification. */
  private async passwords(): Promise<boolean> {
    const { rowCount } = await this.db.query('SELECT FROM sso WHERE required');
    return !rowCount;
  }

  async login(rawEmail: string, password: string) {
    await this.requirePasswords();
    const email = rawEmail.toLowerCase();
    if (!(await this.verify(email, password))) throw new UnauthorizedException();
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

  /** À qui s'adresse un lien d'invitation. */
  async invitation(token: string): Promise<{ email: string }> {
    const { rows } = await this.db.query<{ email: string }>(
      'SELECT email FROM invitations WHERE token_hash = $1 AND expires_at > now()',
      [hash(token)],
    );
    if (!rows[0]) throw expired();
    return rows[0];
  }

  /** La personne invitée choisit son mot de passe, et se trouve connectée. */
  async acceptInvitation(token: string, password: string) {
    await this.requirePasswords();
    const { email } = await this.invitation(token);
    const { rowCount } = await this.db.query(
      `WITH used AS (DELETE FROM invitations WHERE token_hash = $1 RETURNING email)
       UPDATE users u SET password_hash = $2 FROM used WHERE u.email = used.email`,
      [hash(token), await hashPassword(password)],
    );
    if (!rowCount) throw expired(); // le lien vient de servir ailleurs
    return this.openSession(email);
  }

  async changePassword({ token, email }: Session, current: string, password: string) {
    // Pas d'erreur 401 : pour le dashboard, elle veut dire que la session est finie.
    if (!(await this.verify(email, current))) {
      throw new BadRequestException("Le mot de passe actuel n'est pas le bon.");
    }
    await this.db.query('UPDATE users SET password_hash = $2 WHERE email = $1', [
      email,
      await hashPassword(password),
    ]);
    await this.db.query('DELETE FROM sessions WHERE email = $1 AND token_hash <> $2', [
      email,
      hash(token),
    ]);
  }

  private async verify(email: string, password: string): Promise<boolean> {
    // La tentative est enregistrée avant d'être comptée : des essais lancés
    // en parallèle ne peuvent pas passer sous la limite.
    await this.db.query('INSERT INTO login_attempts (email) VALUES ($1)', [
      email,
    ]);
    const { rows } = await this.db.query<{ attempts: number; hash: string | null }>(
      `SELECT
         (SELECT count(*)::int FROM login_attempts
          WHERE email = $1 AND at > now() - interval '15 minutes') AS attempts,
         (SELECT password_hash FROM users WHERE email = $1) AS hash`,
      [email],
    );
    const { attempts, hash: stored } = rows[0];
    if (attempts > MAX_ATTEMPTS) {
      throw new HttpException('Trop de tentatives. Réessayez dans 15 minutes.', 429);
    }
    // Pas de mot de passe : la personne est inconnue, ou invitée et pas encore venue.
    const valid = await verifyPassword(password, stored ?? (await this.decoy));
    if (!stored || !valid) return false;
    await this.db.query('DELETE FROM login_attempts WHERE email = $1', [email]);
    return true;
  }

  private async requirePasswords() {
    if (await this.passwords()) return;
    throw new ForbiddenException("Connectez-vous avec le compte de l'entreprise.");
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

const expired = () =>
  new NotFoundException(
    'Ce lien a déjà servi ou a expiré. Demandez-en un autre à un administrateur.',
  );
