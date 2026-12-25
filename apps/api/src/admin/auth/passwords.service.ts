import { randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { hashPassword, verifyPassword } from '../password.js';
import type { Session } from '../session.js';
import { hash } from './token.js';

export const MAX_ATTEMPTS = 10; // par email, sur 15 minutes

@Injectable()
export class PasswordsService {
  // Comparé quand l'email est inconnu, pour que la durée de réponse ne le révèle pas.
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(private readonly db: Pool) {}

  /** Faux si l'entreprise impose son propre compte, et sa double authentification. */
  private async passwords(): Promise<boolean> {
    const { rowCount } = await this.db.query('SELECT FROM sso WHERE required');
    return !rowCount;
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

  async verify(email: string, password: string): Promise<boolean> {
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

  async requirePasswords() {
    if (await this.passwords()) return;
    throw new ForbiddenException("Connectez-vous avec le compte de l'entreprise.");
  }
}
