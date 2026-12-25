import { HttpException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { missing } from '../fill.js';
import type { Recipient } from './accepted.js';
import type { Planned } from './plan.js';

export const MAX_WAITING = 100_000; // d'une app suspendue. Ensuite, l'API refuse

/** Protège des envois en masse que personne n'a voulus. */
@Injectable()
export class LimitService {
  constructor(
    private readonly db: Pool,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Au-delà de sa limite, l'app est suspendue. Rien n'est refusé ni perdu : ses messages
   * attendent qu'une personne décide.
   */
  async checkLimit(appId: string, limit: number) {
    const { rowCount } = await this.db.query(
      `UPDATE apps a SET paused_at = now(), paused_by = NULL
       WHERE id = $1 AND paused_at IS NULL AND $2::bigint < (
         SELECT count(*) FROM (
           SELECT FROM notifications n
           WHERE n.app_id = $1 AND n.created_at > GREATEST(now() - interval '1 hour', a.resumed_at)
           LIMIT $2::bigint + 1
         ) AS sent)`,
      [appId, limit],
    );
    if (!rowCount) return;
    await this.alerts.found({
      app: appId,
      key: 'limit',
      level: 'critical',
      title: 'Envois suspendus : la limite est dépassée',
      detail: `Plus de ${limit} messages en une heure. Les suivants attendent. Selon la cause, reprenez les envois, relevez la limite ou abandonnez ces messages.`,
    });
  }

  /** Une app suspendue qui s'emballe ne doit pas remplir la base. */
  async refuseFlood(appId: string) {
    const { rows } = await this.db.query<{ full: boolean }>(
      `SELECT count(*) = $2 AS full FROM (
         SELECT FROM notifications WHERE app_id = $1 AND status = 'queued' LIMIT $2
       ) AS waiting`,
      [appId, MAX_WAITING],
    );
    if (rows[0].full) {
      throw new HttpException(
        `Les envois de « ${appId} » sont suspendus, et trop de messages attendent déjà`,
        429,
      );
    }
  }

  /** Signale les variables que l'app a oubliées : ses messages partent avec des blancs. */
  async reportBlanks(appId: string, event: string, templates: Planned[], recipients: Recipient[]) {
    const blanks = new Set<string>();
    for (const t of templates) {
      for (const { email, data = {} } of recipients) {
        if (t.channel !== 'email' || email) missing(t, data).forEach((name) => blanks.add(name));
      }
    }
    if (!blanks.size) return;
    await this.alerts.found({
      app: appId,
      key: 'blanks',
      level: 'warn',
      title: 'Des messages partent avec des blancs',
      detail: `Pour « ${event} », il manque dans data : ${[...blanks].join(', ')}. Complétez l'appel dans l'app, ou corrigez le message.`,
    });
  }
}
