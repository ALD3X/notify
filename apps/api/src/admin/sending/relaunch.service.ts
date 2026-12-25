import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import type { Channel } from '../../notify/notification.js';
import { QueueService } from '../../notify/queue.service.js';
import { NEXT_DUE, PLANNED } from '../../schedule.js';
import { type LogFilter, MATCHES, matching, RESENDABLE } from '../log-matching.js';
import { resolvePeriod } from '../period.js';

export type Moved = { id: string; channel: Channel; dueAt: Date };

/** Fait partir des messages à une autre date que prévu. */
@Injectable()
export class RelaunchService {
  private readonly log = new Logger('sending');

  constructor(
    private readonly db: Pool,
    private readonly queues: QueueService,
  ) {}

  /** Les heures où l'app envoie, chaque jour. null : à toute heure. */
  async setHours(app: string, hours: { from: string; to: string } | null) {
    const { rowCount } = await this.db.query(
      'UPDATE apps SET opens_at = $2, closes_at = $3 WHERE id = $1',
      [app, hours?.from ?? null, hours?.to ?? null],
    );
    if (!rowCount) throw new NotFoundException(`L'app « ${app} » n'existe pas.`);
    // Ce qui attendait l'ouverture suit les nouveaux horaires.
    const { rows } = await this.db.query<Moved>(
      `UPDATE notifications n SET due_at = ${NEXT_DUE()}
       FROM apps a WHERE a.id = n.app_id AND a.id = $1 AND NOT n.anytime AND ${PLANNED}
       RETURNING n.id, n.channel, n.due_at AS "dueAt"`,
      [app],
    );
    this.relaunch(rows);
  }

  /** Envoie tout de suite un message qui attendait une date ou l'ouverture des envois. */
  async sendNow(app: string, id: string): Promise<boolean> {
    const { rows } = await this.db.query<Moved>(
      `UPDATE notifications n SET anytime = true, send_at = NULL, due_at = now()
       WHERE n.id = $1 AND n.app_id = $2 AND ${PLANNED}
       RETURNING n.id, n.channel, n.due_at AS "dueAt"`,
      [id, app],
    );
    this.relaunch(rows);
    return rows.length > 0;
  }

  /**
   * Relance des échecs : un message précis, ou tous ceux que montre le journal. Un contenu
   * effacé ou périmé ne peut pas repartir. Renvoie le nombre de messages relancés.
   */
  async resend(app: string, filter: LogFilter & { id?: string }): Promise<number> {
    const period = await resolvePeriod(this.db, filter);
    const { rows } = await this.db.query<Moved>(
      `UPDATE notifications n SET status = 'queued', error = NULL, attempts = 0,
         queued_at = now(), due_at = ${NEXT_DUE()}
       FROM apps a WHERE a.id = n.app_id AND a.id = $8
         AND ${RESENDABLE} AND (n.id = $7 OR $7::uuid IS NULL AND ${MATCHES})
       RETURNING n.id, n.channel, n.due_at AS "dueAt"`,
      [...matching(period, filter, [app]), filter.id ?? null, app],
    );
    this.relaunch(rows);
    return rows.length;
  }

  /** Il peut y en avoir des milliers, après une longue panne : la réponse ne les attend pas. */
  private relaunch(messages: Moved[]) {
    this.queues.relaunch(messages).catch((e) => this.log.error(e));
  }
}
