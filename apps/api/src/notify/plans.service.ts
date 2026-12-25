import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Pool } from 'pg';
import { opening } from '../schedule.js';
import type { Recipient } from './accepted.js';
import type { CommonInput, Planned } from './plan.js';

/** Ce que l'app a écrit pour cet événement, et ce que les personnes en refusent. */
@Injectable()
export class MessagePlans {
  constructor(private readonly db: Pool) {}

  /** Un modèle par canal, avec sa date de départ. urgent : sans attendre l'ouverture des envois. */
  async plan(appId: string, dto: CommonInput, sendAt: Date | null, urgent: boolean) {
    // Un message daté, périssable ou avec un fichier a sa propre raison de partir seul.
    const alone = urgent || Boolean(sendAt || dto.ttl);
    const withFiles = Boolean(dto.attachments?.length);
    const { rows: templates } = await this.db.query<Planned>(
      `SELECT t.channel, t.title, t.body, t.format, t.button, m.link, a.paused_at IS NOT NULL AS paused,
         a.hourly_limit AS "limit", a.senders, a.email_provider AS provider,
         EXISTS (SELECT FROM microsoft) AS microsoft, g.groupable,
         o.anytime, CASE WHEN o.anytime THEN o.at ELSE ${opening('o.at')} END AS "dueAt"
       FROM templates t JOIN apps a ON a.id = t.app_id
       LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       CROSS JOIN LATERAL (
         SELECT m.group_minutes IS NOT NULL AND NOT $5 AND t.channel <> 'inbox'
           AND NOT (t.channel = 'email' AND $6) AS groupable
       ) AS g
       CROSS JOIN LATERAL (
         SELECT GREATEST(now(), $3::timestamptz)
             + make_interval(mins => CASE WHEN g.groupable THEN m.group_minutes ELSE 0 END) AS at,
           -- La cloche ne dérange personne : elle n'a pas d'horaires.
           $4 OR COALESCE(m.anytime, false) OR t.channel = 'inbox' AS anytime
       ) AS o
       WHERE t.app_id = $1 AND t.event = $2`,
      [appId, dto.event, sendAt, urgent, alone, withFiles],
    );
    if (!templates.length) {
      throw new UnprocessableEntityException(
        `Aucun message n'est écrit pour l'événement « ${dto.event} »`,
      );
    }
    return templates;
  }

  /** « canal personne » pour chaque refus de ce message. */
  async refusals(appId: string, event: string, recipients: Recipient[]) {
    const { rows } = await this.db.query<{ refusal: string }>(
      `SELECT o.channel || ' ' || o.user_id AS refusal
       FROM opt_outs o JOIN messages m ON m.app_id = o.app_id AND m.event = o.event
       WHERE o.app_id = $1 AND o.event = $2 AND o.user_id = ANY($3) AND m.label IS NOT NULL`,
      [appId, event, recipients.map(({ userId }) => userId)],
    );
    return new Set(rows.map(({ refusal }) => refusal));
  }
}
