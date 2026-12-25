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
import { TwoFactorService } from './two-factor.service.js';

const SESSION_DAYS = 7;
const CHALLENGE_MINUTES = 5; // pour donner le code, après le mot de passe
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
  /** Comment cette session s'est ouverte. */
  via: 'password' | 'sso';
  twoFactor: boolean;
  /** Les codes de secours qui lui restent. */
  codesLeft: number;
  /** Elle doit activer la double authentification avant de continuer. */
  mustEnroll: boolean;
  access: Access;
}

@Injectable()
export class AuthService {
  // Comparé quand l'email est inconnu, pour que la durée de réponse ne le révèle pas.
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(
    private readonly db: Pool,
    private readonly twoFactor: TwoFactorService,
  ) {}

  /** Faux si l'entreprise impose son propre compte, et sa double authentification. */
  private async passwords(): Promise<boolean> {
    const { rowCount } = await this.db.query('SELECT FROM sso WHERE required');
    return !rowCount;
  }

  async login(rawEmail: string, password: string) {
    await this.requirePasswords();
    const email = rawEmail.toLowerCase();
    if (!(await this.verify(email, password))) throw new UnauthorizedException();
    const { rows } = await this.db.query<{ protected: boolean }>(
      'SELECT totp_secret IS NOT NULL AS protected FROM users WHERE email = $1',
      [email],
    );
    if (!rows[0]?.protected) return this.openSession(email);
    // Le mot de passe ne repart pas avec le code : ce jeton dit qu'il était bon.
    const { token, hash } = newToken();
    await this.db.query(
      `INSERT INTO login_challenges (token_hash, email, expires_at)
       VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [hash, email, CHALLENGE_MINUTES],
    );
    return { challenge: token, maxAge: CHALLENGE_MINUTES * 60 };
  }

  /** Le second facteur : un code du téléphone, ou un code de secours. */
  async loginWithCode(challenge: string, code: string) {
    await this.requirePasswords();
    const { rows } = await this.db.query<{ email: string }>(
      'SELECT email FROM login_challenges WHERE token_hash = $1 AND expires_at > now()',
      [hash(challenge)],
    );
    if (!rows[0]) throw new NotFoundException('Recommencez : le délai pour donner le code est passé.');
    const { email } = rows[0];
    if (!(await this.twoFactor.check(email, code))) throw new UnauthorizedException();
    const { rowCount } = await this.db.query('DELETE FROM login_challenges WHERE token_hash = $1', [
      hash(challenge),
    ]);
    if (!rowCount) throw new NotFoundException('Recommencez : ce code vient de servir ailleurs.');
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
      via: Account['via'];
      twoFactor: boolean;
      codesLeft: number;
      admin: boolean;
      permissions: Permission[];
    }>(
      `SELECT s.email, bool_and(u.password_hash IS NOT NULL) AS password,
         s.via, bool_and(u.totp_secret IS NOT NULL) AS "twoFactor",
         max(cardinality(u.recovery_codes)) AS "codesLeft",
         COALESCE(bool_or(r.admin), false) AS admin,
         COALESCE(jsonb_agg(jsonb_build_object('app', p.app_id, 'read', p.can_read,
           'write', p.can_write, 'delete', p.can_delete)) FILTER (WHERE p.role_id IS NOT NULL),
           '[]') AS permissions
       FROM sessions s JOIN users u ON u.email = s.email
       LEFT JOIN user_roles ur ON ur.email = s.email
       LEFT JOIN roles r ON r.id = ur.role_id
       LEFT JOIN permissions p ON p.role_id = r.id
       WHERE s.token_hash = $1 AND s.expires_at > now()
       GROUP BY s.token_hash`,
      [hash(token)],
    );
    if (!rows[0]) return null;
    const { admin, permissions, ...account } = rows[0];
    const access = new Access(admin, permissions);
    const mustEnroll =
      !account.twoFactor && (await this.twoFactor.isRequired({ via: account.via, access }));
    return { ...account, mustEnroll, access };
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

  async changePassword(me: Session, current: string, password: string) {
    const { email } = me;
    await this.confirmPassword(email, current);
    await this.db.query('UPDATE users SET password_hash = $2 WHERE email = $1', [
      email,
      await hashPassword(password),
    ]);
    await this.closeOthers(me);
  }

  async confirmPassword(email: string, password: string) {
    // Pas d'erreur 401 : pour le dashboard, elle veut dire que la session est finie.
    if (!(await this.verify(email, password))) {
      throw new BadRequestException("Le mot de passe actuel n'est pas le bon.");
    }
  }

  /** Déconnecte ses autres appareils. */
  async closeOthers({ email, token }: Session) {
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

  async openSession(email: string, days = SESSION_DAYS, via: Account['via'] = 'password') {
    const { token, hash } = newToken();
    await this.db.query(
      `INSERT INTO sessions (token_hash, email, expires_at, via)
       VALUES ($1, $2, now() + make_interval(days => $3), $4)`,
      [hash, email, days, via],
    );
    await this.db.query('UPDATE users SET last_login_at = now() WHERE email = $1', [email]);
    return { token, maxAge: days * 24 * 3600 };
  }
}

const expired = () =>
  new NotFoundException(
    'Ce lien a déjà servi ou a expiré. Demandez-en un autre à un administrateur.',
  );
