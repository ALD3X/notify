import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Pool } from 'pg';
import { alone, LOCKS, transaction } from '../db.js';
import { sendMail } from '../sendgrid.js';
import { ChannelsService } from './channels.service.js';
import { type Notice, toEmail, toPush } from './compose.js';
import { SettingsService } from './settings.service.js';
import { WebPushService } from './web-push.service.js';

type Via = 'email' | 'push' | 'channel';

const EVERY = 15_000;
const MAX_ATTEMPTS = 8; // espacés de 30 s, 1 min, 2 min... soit environ une heure

/** Une règle ne montre à personne une app que ses rôles lui cachent. */
const CAN_READ = `EXISTS (
  SELECT FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id
  LEFT JOIN permissions pe ON pe.role_id = ro.id
  WHERE ur.email = p.email
    AND (ro.admin OR pe.can_read AND (pe.app_id IS NULL OR pe.app_id = p.app_id))
)`;

/**
 * Prévient les bonnes personnes. Les règles sont comparées aux alertes ouvertes à chaque
 * passage, sans rien garder en mémoire : un redémarrage n'oublie ni alerte ni relance.
 */
@Injectable()
export class AlertDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('alerts');
  private timer?: NodeJS.Timeout;
  private soon?: NodeJS.Timeout;
  private running?: Promise<void>;

  /** Un message par destination dans ce délai, en secondes. Les suivants s'y regroupent. */
  gap = 60;

  constructor(
    private readonly db: Pool,
    private readonly settings: SettingsService,
    private readonly channels: ChannelsService,
    private readonly push: WebPushService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => this.tick(), EVERY);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    clearTimeout(this.soon);
    await this.running;
  }

  /** Une alerte vient de s'ouvrir ou de changer. L'instant d'attente en regroupe plusieurs. */
  wake() {
    this.soon ??= setTimeout(() => {
      this.soon = undefined;
      this.tick();
    }, 1_000);
  }

  private tick() {
    this.running ??= this.run()
      .catch((e) => this.log.error(e))
      .finally(() => (this.running = undefined));
  }

  async run() {
    await alone(this.db, LOCKS.dispatch, async () => {
      await this.plan();
      await this.deliver();
    });
  }

  /** Décide qui doit apprendre quoi, d'après les règles. */
  private plan() {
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

  /** Envoie ce qui attend. Tout ce qui vise la même destination tient dans un message. */
  private async deliver() {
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
