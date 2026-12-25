import { createHash, randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { SecretBox } from '../secret-box.js';
import type { Session } from './session.js';
import { findStep, newSecret, uriOf } from './totp.js';

export const POLICIES = ['optional', 'admins', 'everyone'] as const;
/** Qui doit l'activer, parmi les personnes qui se connectent avec un mot de passe. */
export type Policy = (typeof POLICIES)[number];

const MAX_ATTEMPTS = 10; // par personne, sur 15 minutes
const CODES = 8;
// Sans 0, O, 1, I ni L, qui se confondent à la lecture.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const hash = (code: string) => createHash('sha256').update(code).digest('hex');
const newCode = () => Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
export const totpOwner = (email: string) => `double authentification ${email}`;

/** Un second facteur pour les comptes locaux : un code du téléphone, ou un code de secours. */
@Injectable()
export class TwoFactorService {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly db: Pool) {}

  /** Sans ENCRYPTION_KEY, aucun secret ne peut être gardé : rien n'est donc imposé. */
  get available() {
    return this.box !== null;
  }

  /** Un secret à scanner. Il ne sert qu'une fois confirmé par un code : l'ancien vaut d'ici là. */
  async start(email: string) {
    if (!this.box) {
      throw new BadRequestException(
        "Un administrateur doit d'abord ajouter la variable ENCRYPTION_KEY à l'API.",
      );
    }
    const secret = newSecret();
    await this.db.query('UPDATE users SET totp_pending = $2 WHERE email = $1', [
      email,
      this.box.seal(secret, totpOwner(email)),
    ]);
    return { secret, uri: uriOf(secret, email) };
  }

  /** Le téléphone donne le bon code : la double authentification est active. */
  async confirm(email: string, code: string): Promise<string[]> {
    await this.count(email);
    const { rows } = await this.db.query<{ pending: Buffer | null }>(
      'SELECT totp_pending AS pending FROM users WHERE email = $1',
      [email],
    );
    const { pending } = rows[0];
    if (!pending) throw new BadRequestException('Recommencez : ce QR code ne sert plus.');
    const step = findStep(this.box!.open(pending, totpOwner(email)), readCode(code));
    if (step === null) throw wrong();
    const { rowCount } = await this.db.query(
      `UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_step = $2
       WHERE email = $1 AND totp_pending = $3`,
      [email, step, pending],
    );
    if (!rowCount) throw new BadRequestException('Recommencez : ce QR code ne sert plus.');
    await this.forget(email);
    return this.renew(email);
  }

  /** De nouveaux codes de secours. Les précédents ne marchent plus. */
  async renewCodes(email: string, code: string): Promise<string[]> {
    if (!(await this.check(email, code))) throw wrong();
    return this.renew(email);
  }

  private async renew(email: string): Promise<string[]> {
    const codes = Array.from({ length: CODES }, newCode);
    await this.db.query('UPDATE users SET recovery_codes = $2 WHERE email = $1', [
      email,
      codes.map(hash),
    ]);
    return codes.map((code) => `${code.slice(0, 5)}-${code.slice(5)}`);
  }

  async remove(me: Session, code: string) {
    if (await this.isRequired(me)) {
      throw new ConflictException(
        "Un administrateur impose la double authentification. Vous pouvez changer de téléphone, pas la retirer.",
      );
    }
    if (!(await this.check(me.email, code))) throw wrong();
    await this.db.query(
      `UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_step = NULL,
         recovery_codes = '{}' WHERE email = $1`,
      [me.email],
    );
  }

  /** Vrai si ce code est le bon. Il ne pourra plus servir. */
  async check(email: string, input: string): Promise<boolean> {
    await this.count(email);
    const code = readCode(input);
    if (!(await (/^\d{6}$/.test(code) ? this.usePhone(email, code) : this.useRecovery(email, code)))) {
      return false;
    }
    await this.forget(email);
    return true;
  }

  private async usePhone(email: string, code: string): Promise<boolean> {
    const { rows } = await this.db.query<{ secret: Buffer | null }>(
      'SELECT totp_secret AS secret FROM users WHERE email = $1',
      [email],
    );
    if (!rows[0]?.secret) return false;
    let secret: string;
    try {
      secret = this.box!.open(rows[0].secret, totpOwner(email));
    } catch {
      throw new BadRequestException(
        "Le code du téléphone ne peut plus être vérifié, car ENCRYPTION_KEY a changé. Utilisez un code de secours.",
      );
    }
    const step = findStep(secret, code);
    if (step === null) return false;
    const { rowCount } = await this.db.query(
      'UPDATE users SET totp_step = $2 WHERE email = $1 AND (totp_step IS NULL OR totp_step < $2)',
      [email, step],
    );
    return Boolean(rowCount);
  }

  private async useRecovery(email: string, code: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE users SET recovery_codes = array_remove(recovery_codes, $2)
       WHERE email = $1 AND $2 = ANY(recovery_codes)`,
      [email, hash(code)],
    );
    return Boolean(rowCount);
  }

  /**
   * À part des essais de mot de passe : en donner un bon remettrait sinon ce compteur à zéro. Noté
   * avant d'être compté : des essais lancés en même temps ne passent pas sous la limite.
   */
  private async count(email: string) {
    const key = `code:${email}`;
    await this.db.query('INSERT INTO login_attempts (email) VALUES ($1)', [key]);
    const { rows } = await this.db.query<{ attempts: number }>(
      `SELECT count(*)::int AS attempts FROM login_attempts
       WHERE email = $1 AND at > now() - interval '15 minutes'`,
      [key],
    );
    if (rows[0].attempts > MAX_ATTEMPTS) {
      throw new HttpException('Trop de tentatives. Réessayez dans 15 minutes.', 429);
    }
  }

  private async forget(email: string) {
    await this.db.query('DELETE FROM login_attempts WHERE email = $1', [`code:${email}`]);
  }

  // --- Qui doit l'activer ---

  async policy(): Promise<Policy> {
    const { rows } = await this.db.query<{ policy: Policy }>(
      'SELECT two_factor AS policy FROM settings',
    );
    return rows[0].policy;
  }

  async setPolicy(policy: Policy) {
    if (policy !== 'optional' && !this.available) {
      throw new BadRequestException("Ajoutez d'abord la variable ENCRYPTION_KEY à l'API.");
    }
    await this.db.query('UPDATE settings SET two_factor = $1', [policy]);
  }

  /** Les comptes locaux, et ceux qui l'ont activée. */
  async progress(): Promise<{ accounts: number; enabled: number }> {
    const { rows } = await this.db.query<{ accounts: number; enabled: number }>(
      `SELECT count(*)::int AS accounts, count(totp_secret)::int AS enabled
       FROM users WHERE password_hash IS NOT NULL`,
    );
    return rows[0];
  }

  async isRequired({ via, access }: Pick<Session, 'via' | 'access'>): Promise<boolean> {
    if (via !== 'password' || !this.available) return false;
    const policy = await this.policy();
    return policy === 'everyone' || (policy === 'admins' && access.admin);
  }
}

/** Une personne recopie un code avec des espaces, un tiret ou des minuscules. */
const readCode = (input: string) => input.replace(/[\s-]/g, '').toUpperCase();

const wrong = () => new BadRequestException("Ce code n'est pas le bon, ou il a déjà servi.");
