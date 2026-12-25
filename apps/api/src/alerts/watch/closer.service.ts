import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { MEASURED } from './measured.js';

@Injectable()
export class AlertCloser {
  constructor(private readonly db: Pool) {}

  async close() {
    // Dix minutes sans revoir le problème : une panne qui clignote ne fait qu'une alerte.
    await this.db.query(
      `UPDATE alerts SET resolved_at = now()
       WHERE resolved_at IS NULL AND NOT reported AND key = ANY($1)
         AND last_at < now() - interval '10 minutes'`,
      [MEASURED],
    );
    // Un message est parti depuis : le réglage refusé a été corrigé.
    await this.db.query(
      `UPDATE alerts a SET resolved_at = now()
       WHERE resolved_at IS NULL AND NOT reported
         AND key IN ('refused:email', 'refused:push', 'refused:microsoft')
         AND EXISTS (
           SELECT FROM notifications n
           WHERE n.sent_at > a.last_at AND n.created_at > a.last_at - interval '1 hour'
             AND CASE
               WHEN a.key = 'refused:microsoft' THEN n.via = 'microsoft'
               -- La clé de SendGrid ou de Firebase, commune à toutes les apps
               WHEN a.app_id IS NULL THEN n.channel = split_part(a.key, ':', 2) AND n.via IS NULL
               -- Par le chemin habituel de l'app : ni le secours, ni la boîte d'une personne
               ELSE n.app_id = a.app_id AND n.channel = split_part(a.key, ':', 2)
                 AND n.via IS DISTINCT FROM 'smtp' AND n.sender IS NULL
             END)`,
    );
    // L'app demande de nouveau des envois.
    await this.db.query(
      `UPDATE alerts a SET resolved_at = now()
       WHERE resolved_at IS NULL AND NOT reported AND key = 'silence'
         AND EXISTS (
           SELECT FROM notifications n WHERE n.app_id = a.app_id AND n.created_at > a.last_at)`,
    );
    // Sans nouvelles depuis longtemps : fermée sans déranger personne.
    await this.db.query(
      `WITH forgotten AS (
         UPDATE alerts SET resolved_at = now(), forgotten = true
         WHERE resolved_at IS NULL
           AND (reported OR key IN ('refused:apns', 'refused:call', 'refused:sender',
             'refused:mailbox', 'unknown-event', 'blanks', 'silence', 'sso',
             'sso-groups', 'rekey'))
           AND last_at < now() - CASE WHEN level >= 'error' THEN interval '7 days'
             ELSE interval '1 day' END
         RETURNING id
       )
       DELETE FROM alert_notices WHERE alert_id IN (SELECT id FROM forgotten)`,
    );
  }
}
