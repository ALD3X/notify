import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { RequeueService } from '../notify/requeue.service.js';

/** Garder la main sur les envois d'une app : les suspendre, les limiter, les relancer. */
@Injectable()
export class SendingService {
  private readonly log = new Logger('sending');

  constructor(
    private readonly db: Pool,
    private readonly requeues: RequeueService,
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
    this.requeues.enqueueWaiting(app).catch((e) => this.log.error(e));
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
}
