import { createHash, randomBytes } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { hashPassword, verifyPassword } from './password.js';

const SESSION_DAYS = 7;
const MAX_ATTEMPTS = 10; // par email, sur 15 minutes

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  // Comparé quand l'email est inconnu, pour que la durée de réponse ne le révèle pas.
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(private readonly db: Pool) {}

  async login(rawEmail: string, password: string) {
    const email = rawEmail.toLowerCase();
    // La tentative est enregistrée avant d'être comptée : des essais lancés
    // en parallèle ne peuvent pas passer sous la limite.
    await this.db.query('INSERT INTO login_attempts (email) VALUES ($1)', [
      email,
    ]);
    const { rows } = await this.db.query<{ attempts: number; hash?: string }>(
      `SELECT
         (SELECT count(*)::int FROM login_attempts
          WHERE email = $1 AND at > now() - interval '15 minutes') AS attempts,
         (SELECT password_hash FROM users WHERE email = $1) AS hash`,
      [email],
    );
    const { attempts, hash: stored } = rows[0];
    if (attempts > MAX_ATTEMPTS) {
      throw new HttpException('Trop de tentatives', 429);
    }
    const valid = await verifyPassword(password, stored ?? (await this.decoy));
    if (!stored || !valid) throw new UnauthorizedException();

    const token = randomBytes(32).toString('base64url');
    await this.db.query(
      `INSERT INTO sessions (token_hash, email, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [hash(token), email, SESSION_DAYS],
    );
    await this.db.query('DELETE FROM login_attempts WHERE email = $1', [email]);
    return { token, maxAge: SESSION_DAYS * 24 * 3600 };
  }

  async logout(token: string) {
    await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [
      hash(token),
    ]);
  }

  /** Le compte connecté avec ce jeton, ou null si la session n'est plus valable. */
  async accountOf(token: string): Promise<string | null> {
    const { rows } = await this.db.query<{ email: string }>(
      'SELECT email FROM sessions WHERE token_hash = $1 AND expires_at > now()',
      [hash(token)],
    );
    return rows[0]?.email ?? null;
  }
}

/** Ce que SessionGuard ajoute à la requête. */
export type AdminRequest = { session: { token: string; email: string } };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    const email = await this.auth.accountOf(token);
    if (!email) throw new UnauthorizedException();
    req.session = { token, email };
    return true;
  }
}
