import { Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { AuthService } from '../auth.service.js';
import { hashPassword } from '../password.js';
import { PasswordsService } from './passwords.service.js';
import { hash } from './token.js';

export const expired = () =>
  new NotFoundException(
    'Ce lien a déjà servi ou a expiré. Demandez-en un autre à un administrateur.',
  );

@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: Pool,
    private readonly authService: AuthService,
    private readonly passwords: PasswordsService,
  ) {}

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
    await this.passwords.requirePasswords();
    const { email } = await this.invitation(token);
    const { rowCount } = await this.db.query(
      `WITH used AS (DELETE FROM invitations WHERE token_hash = $1 RETURNING email)
       UPDATE users u SET password_hash = $2 FROM used WHERE u.email = used.email`,
      [hash(token), await hashPassword(password)],
    );
    if (!rowCount) throw expired(); // le lien vient de servir ailleurs
    return this.authService.openSession(email);
  }
}
