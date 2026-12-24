import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { type Channel, NotifyService } from '../notify.service.js';
import { type LogFilter, MATCHES, matching, RESENDABLE } from './log.service.js';
import { resolvePeriod } from './period.js';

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

  /**
   * Relance des échecs : un message précis, ou tous ceux que montre le journal. Un contenu
   * effacé ou périmé ne peut pas repartir. Renvoie le nombre de messages relancés.
   */
  async resend(app: string, filter: LogFilter & { id?: string }): Promise<number> {
    const period = await resolvePeriod(this.db, filter);
    const { rows } = await this.db.query<{ id: string; channel: Channel }>(
      `UPDATE notifications n SET status = 'queued', error = NULL, attempts = 0, queued_at = now()
       WHERE ${RESENDABLE} AND (n.id = $7 OR $7::uuid IS NULL AND ${MATCHES}) AND n.app_id = $8
       RETURNING n.id, n.channel`,
      [...matching(period, filter, [app]), filter.id ?? null, app],
    );
    // Il peut y en avoir des milliers, après une longue panne : la réponse ne les attend pas.
    this.relaunch(rows).catch((e) => this.log.error(e));
    return rows.length;
  }

  private async relaunch(rows: { id: string; channel: Channel }[]) {
    for (const channel of ['email', 'push'] as const) {
      const messages = rows
        .filter((row) => row.channel === channel)
        .map(({ id }, rank) => ({ id, rank }));
      for (let i = 0; i < messages.length; i += 1_000) {
        const page = messages.slice(i, i + 1_000);
        await this.notify.dropJobs(channel, page.map(({ id }) => id));
        await this.notify.enqueue(channel, page);
      }
    }
  }
}
