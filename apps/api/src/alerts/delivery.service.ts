import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { sendMail } from '../mail.js';
import { ChannelsService } from './channels.service.js';
import { toEmail, toPush } from './compose.js';
import type { Notice } from './describe.js';
import { SettingsService } from './settings.service.js';
import { WebPushService } from './web-push.service.js';

export type Via = 'email' | 'push' | 'channel';

export const MAX_ATTEMPTS = 8; // espacés de 30 s, 1 min, 2 min... soit environ une heure

@Injectable()
export class AlertDelivery {
  private readonly log = new Logger('alerts');
  /** Un message par destination dans ce délai, en secondes. Les suivants s'y regroupent. */
  gap = 60;

  constructor(
    private readonly db: Pool,
    private readonly settings: SettingsService,
    private readonly channels: ChannelsService,
    private readonly push: WebPushService,
  ) {}

  /** Envoie ce qui attend. Tout ce qui vise la même destination tient dans un message. */
  async deliver() {
    const { rows: due } = await this.db.query<{ via: Via; target: string; ids: string[] }>(
      `SELECT d.via, d.target, array_agg(d.id ORDER BY d.id) AS ids
       FROM alert_deliveries d
       WHERE d.sent_at IS NULL AND d.attempts < $1 AND d.due_at <= now()
         -- Sans accès depuis, une personne n'apprend plus rien, pas même la fin d'une alerte.
         AND (d.via = 'channel' OR EXISTS (SELECT FROM users u WHERE u.email = d.target))
         AND NOT EXISTS (
           SELECT FROM alert_deliveries s
           WHERE s.via = d.via AND s.target = d.target
             AND s.sent_at > now() - make_interval(secs => $2))
       GROUP BY d.via, d.target`,
      [MAX_ATTEMPTS, this.gap],
    );
    if (!due.length) return;
    const settings = await this.settings.read();
    await Promise.all(
      due.map(async ({ via, target, ids }) => {
        const { rows: notices } = await this.db.query<Notice>(
          `SELECT a.id, d.kind, a.app_id AS app, a.level, a.title, a.detail, a.count,
             a.opened_at AS "openedAt", a.resolved_at AS "resolvedAt", a.resolved_by AS "resolvedBy"
           FROM alert_deliveries d JOIN alerts a ON a.id = d.alert_id
           WHERE d.id = ANY($1) ORDER BY d.id`,
          [ids],
        );
        try {
          await this.send(via, target, notices, settings);
          await this.db.query(
            `UPDATE alert_deliveries SET sent_at = now(), attempts = attempts + 1, error = NULL
             WHERE id = ANY($1)`,
            [ids],
          );
        } catch (e) {
          const { message } = e as Error;
          this.log.warn(`Alerte non transmise (${via} ${target}) : ${message}`);
          await this.db.query(
            `UPDATE alert_deliveries SET attempts = attempts + 1, error = $2,
               due_at = now() + make_interval(secs => 30 * 2 ^ attempts)
             WHERE id = ANY($1)`,
            [ids, message],
          );
        }
      }),
    );
  }

  private async send(
    via: Via,
    target: string,
    notices: Notice[],
    { from, dashboardUrl }: { from: string | null; dashboardUrl: string | null },
  ) {
    if (process.env.DRY_RUN === 'true') {
      this.log.log(`[DRY_RUN] ${via} ${target} : ${toEmail(notices, null).subject}`);
      return;
    }
    if (via === 'channel') return this.channels.send(target, notices, dashboardUrl);
    if (via === 'push') return this.push.send(target, toPush(notices, dashboardUrl));
    if (!from) throw new Error("Aucun expéditeur n'est choisi pour les alertes");
    await sendMail({
      ...toEmail(notices, dashboardUrl),
      to: target,
      from,
      category: 'alertes',
    });
  }
}
