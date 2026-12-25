import { verify } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { interpret, readKey, type SendGridEvent, UUID } from './tracking-events.js';

/** Le devenir des emails après leur départ : livrés, ouverts, cliqués, rejetés. */
@Injectable()
export class TrackingService {
  private readonly key = readKey();
  readonly enabled = this.key !== null;

  constructor(private readonly db: Pool) {}

  /** SendGrid signe l'horodatage suivi du corps exact de la requête. */
  isSigned(body: Buffer, timestamp: string, signature: string): boolean {
    if (!this.key) return false;
    const signed = Buffer.concat([Buffer.from(timestamp), body]);
    return verify('sha256', signed, this.key, Buffer.from(signature, 'base64'));
  }

  /** Rejouer les mêmes événements ne change rien : la première date est gardée. */
  async record(events: SendGridEvent[]) {
    const known = events.flatMap((e) => {
      const meaning = interpret(e);
      // Le compte SendGrid peut aussi servir à d'autres emails que les nôtres.
      if (!meaning || !UUID.test(e.notification_id ?? '')) return [];
      return [{ ...meaning, id: e.notification_id, at: new Date(e.timestamp * 1000) }];
    });
    if (!known.length) return;
    // Un email ouvert ou cliqué a forcément été livré. Et un email livré est parti,
    // même si SendGrid n'avait pas confirmé l'envoi : inutile de le renvoyer.
    await this.db.query(
      `UPDATE notifications n SET
         status        = CASE WHEN e.delivered IS NULL THEN n.status ELSE 'sent' END,
         error         = CASE WHEN e.delivered IS NULL THEN n.error END,
         sent_at       = COALESCE(n.sent_at, e.delivered),
         delivered_at  = COALESCE(n.delivered_at, e.delivered),
         opened_at     = COALESCE(n.opened_at, e.opened),
         clicked_at    = COALESCE(n.clicked_at, e.clicked),
         complained_at = COALESCE(n.complained_at, e.complained),
         rejected_at   = COALESCE(n.rejected_at, e.rejected),
         reject_reason = COALESCE(n.reject_reason, e.reason)
       FROM (
         SELECT id,
           min(at) FILTER (WHERE kind <> 'rejected') AS delivered,
           min(at) FILTER (WHERE kind = 'opened') AS opened,
           min(at) FILTER (WHERE kind = 'clicked') AS clicked,
           min(at) FILTER (WHERE kind = 'complained') AS complained,
           min(at) FILTER (WHERE kind = 'rejected') AS rejected,
           min(reason) AS reason
         FROM unnest($1::uuid[], $2::text[], $3::timestamptz[], $4::text[])
           AS t(id, kind, at, reason)
         GROUP BY id
       ) e
       WHERE n.id = e.id AND n.channel = 'email'`,
      [
        known.map((e) => e.id),
        known.map((e) => e.kind),
        known.map((e) => e.at),
        known.map((e) => e.reason ?? null),
      ],
    );
  }
}
