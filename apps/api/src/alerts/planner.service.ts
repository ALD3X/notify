import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { transaction } from '../db.js';

/** Une règle ne montre à personne une app que ses rôles lui cachent. */
export const CAN_READ = `EXISTS (
  SELECT FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id
  LEFT JOIN permissions pe ON pe.role_id = ro.id
  WHERE ur.email = p.email
    AND (ro.admin OR pe.can_read AND (pe.app_id IS NULL OR pe.app_id = p.app_id))
)`;

/** Compare les alertes aux règles : qui reste à prévenir ? */
@Injectable()
export class AlertPlanner {
  constructor(private readonly db: Pool) {}

  /** Décide qui doit apprendre quoi, d'après les règles. */
  plan() {
    return transaction(this.db, async (tx) => {
      // Une règle annonce une alerte, puis son aggravation, puis relance si on l'a demandé.
      await tx.query(
        `WITH due AS (
           SELECT a.id AS alert_id, a.app_id, a.level, r.id AS rule_id, r.by_email, r.by_push,
             CASE WHEN n.alert_id IS NULL THEN 'opened'
               WHEN a.level > n.level THEN 'raised'
               ELSE 'reminder' END AS kind
           FROM alerts a
           JOIN alert_rules r ON r.active AND a.level >= r.level AND (
             r.everywhere OR a.app_id IS NULL AND r.service OR EXISTS (
               SELECT FROM alert_rule_apps ra WHERE ra.rule_id = r.id AND ra.app_id = a.app_id))
           LEFT JOIN alert_notices n ON n.alert_id = a.id AND n.rule_id = r.id
           WHERE a.resolved_at IS NULL AND a.acknowledged_at IS NULL AND (
             n.alert_id IS NULL AND a.opened_at <= now() - make_interval(mins => r.after_minutes)
             OR a.level > n.level
             OR n.sent_at <= now() - make_interval(mins => r.repeat_minutes))
         ), noted AS (
           INSERT INTO alert_notices (alert_id, rule_id, level)
           SELECT alert_id, rule_id, level FROM due
           ON CONFLICT (alert_id, rule_id) DO UPDATE SET level = EXCLUDED.level, sent_at = now()
         ), people AS (
           SELECT due.*, t.email FROM due JOIN alert_rule_targets t USING (rule_id)
           WHERE t.email IS NOT NULL
           UNION
           SELECT due.*, ur.email FROM due JOIN alert_rule_targets t USING (rule_id)
           JOIN user_roles ur USING (role_id)
         )
         INSERT INTO alert_deliveries (alert_id, kind, level, via, target)
         SELECT alert_id, kind, level, 'channel', t.channel_id::text
         FROM due JOIN alert_rule_targets t USING (rule_id) WHERE t.channel_id IS NOT NULL
         UNION
         SELECT alert_id, kind, level, 'email', email FROM people p
         WHERE by_email AND ${CAN_READ} AND (SELECT email_from IS NOT NULL FROM settings)
         UNION
         SELECT alert_id, kind, level, 'push', email FROM people p
         WHERE by_push AND ${CAN_READ}
           AND EXISTS (SELECT FROM alert_devices d WHERE d.email = p.email)
         ON CONFLICT DO NOTHING`,
      );
      // La fin d'une alerte s'annonce à ceux qui en ont eu connaissance, sauf à qui l'a
      // fermée. Ce qui n'était pas encore parti ne part plus.
      const { rows: ended } = await tx.query<{ id: string }>(
        `DELETE FROM alert_notices n USING alerts a
         WHERE a.id = n.alert_id AND a.resolved_at IS NOT NULL RETURNING a.id`,
      );
      const ids = ended.map((alert) => alert.id);
      if (!ids.length) return;
      await tx.query(
        'DELETE FROM alert_deliveries WHERE alert_id = ANY($1) AND sent_at IS NULL',
        [ids],
      );
      await tx.query(
        `INSERT INTO alert_deliveries (alert_id, kind, level, via, target)
         SELECT DISTINCT a.id, 'resolved', a.level, d.via, d.target
         FROM alerts a JOIN alert_deliveries d ON d.alert_id = a.id
         WHERE a.id = ANY($1) AND d.target IS DISTINCT FROM a.resolved_by
         ON CONFLICT DO NOTHING`,
        [ids],
      );
    });
  }
}
