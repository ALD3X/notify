import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { type Channel, NotifyService } from '../notify.service.js';
import { NEXT_DUE, PLANNED } from '../schedule.js';
import { type LogFilter, MATCHES, matching, RESENDABLE } from './log.service.js';
import { resolvePeriod } from './period.js';

type Moved = { id: string; channel: Channel; dueAt: Date };

/** Garder la main sur les envois d'une app : les suspendre, les limiter, les relancer. */
@Injectable()
export class SendingService {
  private readonly log = new Logger('sending');

  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
    private readonly alerts: AlertsService,
  ) {}

  /** L'app peut toujours demander des envois. Ils attendent la reprise. */
  async pause(app: string, by: string) {
    await this.db.query(
      'UPDATE apps SET paused_at = now(), paused_by = $2 WHERE id = $1 AND paused_at IS NULL',
      [app, by],
    );
  }

  /** Les messages qui attendaient repartent, du plus ancien au plus récent. */
  async resume(app: string, by: string) {
    const { rowCount } = await this.db.query(
      `UPDATE apps SET paused_at = NULL, paused_by = NULL, resumed_at = now()
       WHERE id = $1 AND paused_at IS NOT NULL`,
      [app],
    );
    if (!rowCount) return;
    await this.alerts.fixed(app, ['limit', 'paused'], by);
    // Il peut y en avoir beaucoup : la réponse ne les attend pas.
    this.notify.enqueueWaiting(app).catch((e) => this.log.error(e));
  }

  /**
   * Abandonne les messages qui attendent. L'app doit être suspendue : sinon, certains
   * partiraient pendant ce temps. Renvoie leur nombre.
   */
  async discard(app: string, by: string): Promise<number> {
    const { rows } = await this.db.query<{ paused: boolean }>(
      'SELECT paused_at IS NOT NULL AS paused FROM apps WHERE id = $1',
      [app],
    );
    if (!rows[0]?.paused) {
      throw new ConflictException("Suspendez d'abord les envois de cette app.");
    }
    const { rowCount } = await this.db.query(
      `UPDATE notifications SET status = 'canceled', error = $2
       WHERE app_id = $1 AND status = 'queued'`,
      [app, `Abandonné par ${by}`],
    );
    return rowCount ?? 0;
  }

  /** null : sans limite. */
  async setLimit(app: string, limit: number | null) {
    const { rowCount } = await this.db.query('UPDATE apps SET hourly_limit = $2 WHERE id = $1', [
      app,
      limit,
    ]);
    if (!rowCount) throw new NotFoundException(`L'app « ${app} » n'existe pas.`);
  }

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
    this.notify.relaunch(messages).catch((e) => this.log.error(e));
  }
}
