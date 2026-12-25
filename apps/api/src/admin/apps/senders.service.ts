import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import type { Provider } from '../../notify/notification.js';
import { allows, formatSender, parseSender } from '../../sender.js';
import { StyleService } from '../../style.service.js';
import { notFound } from './not-found.js';

/** D'où partent les emails d'une app. */
@Injectable()
export class AppSenders {
  constructor(
    private readonly db: Pool,
    private readonly style: StyleService,
  ) {}

  /** provider : absent, il ne change pas. */
  async updateSender(id: string, name: string, email: string, provider?: Provider) {
    const { rows } = await this.db.query<{ provider: Provider; senders: string[] }>(
      'SELECT email_provider AS provider, senders FROM apps WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw notFound(id);
    const by = provider ?? rows[0].provider;
    if (by === 'microsoft' && !allows(rows[0].senders, email.toLowerCase())) {
      throw new BadRequestException(
        `Cette app ne peut pas écrire depuis ${email} par Microsoft 365 : un administrateur doit d'abord lui ouvrir cette adresse.`,
      );
    }
    await this.db.query('UPDATE apps SET email_from = $2, email_provider = $3 WHERE id = $1', [
      id,
      formatSender(name, email),
      by,
    ]);
  }

  /**
   * Les adresses depuis lesquelles l'app peut écrire par Microsoft 365. Chaque envoi les relit :
   * une adresse retirée ne sert plus, même pour les emails qui attendent.
   */
  async saveSenders(id: string, input: string[]): Promise<string[]> {
    const senders = [...new Set(input.map((sender) => sender.toLowerCase()))];
    const style = await this.style.get(id);
    const own = parseSender(style.from).email;
    const { rowCount } = await this.db.query(
      `UPDATE apps SET senders = $2
       WHERE id = $1 AND (email_provider <> 'microsoft' OR $3)`,
      [id, senders, allows(senders, own.toLowerCase())],
    );
    if (!rowCount) {
      throw new ConflictException(
        `Cette app envoie ses emails depuis ${own} par Microsoft 365. Changez d'abord son expéditeur.`,
      );
    }
    return senders;
  }
}
