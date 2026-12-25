import { Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { Access } from '../admin/access.js';
import { refusal } from '../admin/session.js';
import { type Alert, type AlertFilter, COLUMNS, PAGE, READABLE } from './alert.js';

/** Les alertes qu'une personne a le droit de voir. */
@Injectable()
export class AlertReader {
  constructor(private readonly db: Pool) {}

  /** Les alertes ouvertes, les plus graves d'abord, ou les fermées, les dernières d'abord. */
  async list(access: Access, { resolved, app, before }: AlertFilter) {
    const { rows } = await this.db.query<Alert>(
      `SELECT ${COLUMNS} FROM alerts a
       WHERE ${READABLE} AND ($2::text IS NULL OR a.app_id = $2)
         AND (a.resolved_at IS NOT NULL) = $3
         AND ($4::uuid IS NULL OR (a.resolved_at, a.id) <
           (SELECT b.resolved_at, b.id FROM alerts b WHERE b.id = $4))
       ORDER BY ${resolved ? 'a.resolved_at DESC, a.id DESC' : 'a.level DESC, a.opened_at DESC'}
       LIMIT $5`,
      [access.apps('read'), app ?? null, resolved, before ?? null, resolved ? PAGE + 1 : 500],
    );
    const page = resolved ? rows.slice(0, PAGE) : rows;
    return {
      rows: page.map((alert) => this.withRights(alert, access)),
      next: rows.length > page.length ? page.at(-1)?.id : null,
    };
  }

  /** Celles qui attendent quelqu'un. Les simples infos n'en font pas partie. */
  async waiting(access: Access): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM alerts a
       WHERE ${READABLE} AND a.resolved_at IS NULL AND a.acknowledged_at IS NULL
         AND a.level > 'log'`,
      [access.apps('read')],
    );
    return rows[0].count;
  }

  /** Une alerte, et qui a été prévenu. */
  async get(access: Access, id: string) {
    const alert = await this.find(access, id);
    const { rows: deliveries } = await this.db.query(
      `SELECT d.kind, d.level, d.via, COALESCE(c.name, d.target) AS target,
         d.created_at AS "createdAt", d.sent_at AS "sentAt", d.error
       FROM alert_deliveries d
       LEFT JOIN alert_channels c ON d.via = 'channel' AND c.id::text = d.target
       WHERE d.alert_id = $1 AND (d.via <> 'channel' OR c.id IS NOT NULL)
       ORDER BY d.id DESC LIMIT 200`,
      [id],
    );
    return { ...this.withRights(alert, access), deliveries };
  }

  private async find(access: Access, id: string): Promise<Alert> {
    const { rows } = await this.db.query<Alert>(
      `SELECT ${COLUMNS} FROM alerts a WHERE a.id = $1`,
      [id],
    );
    const alert = rows[0];
    if (!alert || !access.can('read', alert.app ?? undefined)) {
      throw new NotFoundException("Cette alerte n'existe pas.");
    }
    return alert;
  }

  async changeable(access: Access, id: string): Promise<Alert> {
    const alert = await this.find(access, id);
    if (!access.can('write', alert.app ?? undefined)) {
      throw refusal('write', alert.app ?? 'toutes les apps');
    }
    return alert;
  }

  private withRights(alert: Alert, access: Access) {
    return { ...alert, canChange: access.can('write', alert.app ?? undefined) };
  }
}
