import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { BY_MICROSOFT } from '../../microsoft.service.js';
import { READY_SINCE } from '../../schedule.js';
import { checkBackup } from '../../smtp.js';
import { STATS_DB } from '../../stats-db.js';
import { MINUTE } from '../../time.js';
import type { Problem } from '../alert.js';
import { duration } from './words.js';

/** Les serveurs et les boîtes par où passent les emails. */
@Injectable()
export class MailChecks {
  private backupChecked = 0;

  constructor(@Inject(STATS_DB) private readonly statsDb: Pool) {}

  /** Microsoft limite le rythme de chaque boîte : un envoi en masse s'y accumule. */
  async mailboxes(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ app: string; count: number; age: number }>(
      `SELECT a.id AS app, count(*)::int AS count,
         extract(epoch FROM now() - min(GREATEST(${READY_SINCE}, a.resumed_at)))::float8 AS age
       FROM notifications n JOIN apps a ON a.id = n.app_id
       WHERE n.status = 'queued' AND n.error IS NULL AND a.paused_at IS NULL
         AND (n.due_at IS NULL OR n.due_at <= now()) AND ${BY_MICROSOFT}
       GROUP BY a.id
       HAVING min(GREATEST(${READY_SINCE}, a.resumed_at)) < now() - interval '15 minutes'
         -- Sinon, tout est arrêté : une autre alerte le dit.
         AND EXISTS (SELECT FROM notifications s WHERE s.app_id = a.id AND s.via = 'microsoft'
           AND s.sent_at > now() - interval '5 minutes')`,
    );
    return rows.map(({ app, count, age }) => ({
      app,
      key: 'mailbox',
      level: 'warn',
      title: "Une boîte Microsoft 365 a trop d'emails à envoyer",
      detail: `${count} emails attendent, le plus ancien depuis ${duration(age)}. Microsoft en accepte 30 par minute et par boîte : un envoi en masse passe mieux par SendGrid.`,
    }));
  }

  /** SendGrid ne marche pas : les emails partent par le serveur de secours. */
  async fallback(): Promise<Problem[]> {
    const { rows } = await this.statsDb.query<{ count: number; cause: string }>(
      `SELECT count(*)::int AS count, mode() WITHIN GROUP (ORDER BY error) AS cause
       FROM notifications
       WHERE via = 'smtp' AND error IS NOT NULL AND sent_at > now() - interval '5 minutes'`,
    );
    const [{ count, cause }] = rows;
    if (!count) return [];
    const key = cause.includes('SendGrid 401')
      ? "Vérifiez SENDGRID_API_KEY, et le crédit d'envois du compte SendGrid."
      : 'Le service réessaie SendGrid chaque minute.';
    return [
      {
        app: null,
        key: 'fallback',
        level: 'error',
        title: 'Les emails partent par le serveur de secours',
        detail: `${count} en 5 minutes. Cause : ${cause}. ${key} Ces emails n'ont pas de suivi : ni livrés, ni ouverts.`,
      },
    ];
  }

  /** Un secours en panne ne se remarquerait que le jour où il doit servir. */
  async backup(): Promise<Problem[]> {
    if (Date.now() < this.backupChecked + 60 * MINUTE) return [];
    const problem = await checkBackup();
    if (!problem) {
      this.backupChecked = Date.now();
      return [];
    }
    return [
      {
        app: null,
        key: 'backup',
        level: 'warn',
        title: "Le serveur d'email de secours ne répond pas",
        detail: `Si SendGrid tombe, les emails attendront son retour. Vérifiez SMTP_URL. Détail : ${problem}.`,
      },
    ];
  }
}
