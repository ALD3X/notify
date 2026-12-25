import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import type { Access } from '../admin/access.js';
import { refusal } from '../admin/session.js';
import { AlertDispatcher } from './dispatcher.service.js';
import type { Level } from './level.js';

export interface Problem {
  /** null : le service lui-même. */
  app: string | null;
  /** Réunit les répétitions d'un même problème. */
  key: string;
  level: Level;
  title: string;
  detail: string;
}

export interface Alert extends Problem {
  id: string;
  reported: boolean;
  count: number;
  openedAt: Date;
  lastAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedBy: string | null;
  resolvedAt: Date | null;
  /** null : fermée toute seule. */
  resolvedBy: string | null;
  /** Fermée faute de nouvelles : rien ne dit que ce soit réglé. */
  forgotten: boolean;
}

export interface AlertFilter {
  resolved: boolean;
  app?: string;
  /** Dernière ligne de la page précédente. */
  before?: string;
}

const MAX_REPORTED = 100; // alertes ouvertes à la fois, par app
const PAGE = 50;

const COLUMNS = `a.id, a.app_id AS app, a.key, a.reported, a.level, a.title, a.detail, a.count,
  a.opened_at AS "openedAt", a.last_at AS "lastAt",
  a.acknowledged_at AS "acknowledgedAt", a.acknowledged_by AS "acknowledgedBy",
  a.resolved_at AS "resolvedAt", a.resolved_by AS "resolvedBy", a.forgotten`;

/** Les apps lisibles, dans $1 : null pour toutes. Une alerte du service demande de tout lire. */
const READABLE = '($1::text[] IS NULL OR a.app_id = ANY($1))';

@Injectable()
export class AlertsService {
  private readonly log = new Logger('alerts');

  constructor(
    private readonly db: Pool,
    private readonly dispatcher: AlertDispatcher,
  ) {}

  /**
   * Un problème repéré par le service. Il ne lève jamais d'erreur : ne pas pouvoir alerter
   * ne doit pas gêner les envois.
   */
  async found(problem: Problem) {
    await this.open(problem, false).catch((e) => this.log.error(e));
  }

  /** Un problème signalé par une app. */
  async report(problem: Problem & { app: string }): Promise<{ id: string }> {
    const { rows } = await this.db.query<{ full: boolean }>(
      `SELECT count(*) >= $3 AND NOT COALESCE(bool_or(key = $2), false) AS full
       FROM alerts WHERE app_id = $1 AND reported AND resolved_at IS NULL`,
      [problem.app, problem.key, MAX_REPORTED],
    );
    if (!rows[0].full) return this.open(problem, true);
    // Une app qui met un numéro de commande dans chaque titre ne doit pas tout noyer.
    return this.open(
      {
        ...problem,
        key: 'trop-d-alertes',
        title: `Plus de ${MAX_REPORTED} alertes ouvertes à la fois`,
        detail: `Les suivantes sont réunies ici. Donnez la même « key » aux répétitions d'un même problème. La dernière : ${problem.title}`,
      },
      true,
    );
  }

  /** L'app annonce que c'est réglé. Sans alerte ouverte, il n'y a rien à faire. */
  async settle(app: string, key: string) {
    const { rowCount } = await this.db.query(
      `UPDATE alerts SET resolved_at = now()
       WHERE app_id = $1 AND key = $2 AND reported AND resolved_at IS NULL`,
      [app, key],
    );
    if (rowCount) this.dispatcher.wake();
  }

  /** Ces problèmes viennent d'être réglés, par une action de cette personne ou tout seuls. */
  async fixed(app: string | null, keys: string[], email: string | null) {
    const { rowCount } = await this.db.query(
      `UPDATE alerts SET resolved_at = now(), resolved_by = $3
       WHERE app_id IS NOT DISTINCT FROM $1 AND key = ANY($2) AND NOT reported
         AND resolved_at IS NULL`,
      [app, keys, email],
    );
    if (rowCount) this.dispatcher.wake();
  }

  private async open(p: Problem, reported: boolean): Promise<{ id: string }> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO alerts AS a (app_id, key, level, title, detail, reported)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (COALESCE(app_id, ''), reported, key) WHERE resolved_at IS NULL DO UPDATE SET
         count = a.count + EXCLUDED.reported::int, last_at = now(),
         title = EXCLUDED.title, detail = EXCLUDED.detail,
         level = GREATEST(a.level, EXCLUDED.level),
         -- Plus grave que ce qui avait été pris en charge : à reprendre.
         acknowledged_at = CASE WHEN EXCLUDED.level > a.level THEN NULL ELSE a.acknowledged_at END,
         acknowledged_by = CASE WHEN EXCLUDED.level > a.level THEN NULL ELSE a.acknowledged_by END
       RETURNING id`,
      [p.app, p.key, p.level, p.title, p.detail, reported],
    );
    this.dispatcher.wake();
    return rows[0];
  }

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

  /** Quelqu'un s'en occupe : les relances et les règles qui patientaient s'arrêtent. */
  async acknowledge(access: Access, id: string, email: string): Promise<Alert> {
    const alert = await this.changeable(access, id);
    await this.db.query(
      `UPDATE alerts SET acknowledged_at = now(), acknowledged_by = $2
       WHERE id = $1 AND acknowledged_at IS NULL AND resolved_at IS NULL`,
      [id, email],
    );
    return alert;
  }

  async resolve(access: Access, id: string, email: string): Promise<Alert> {
    const alert = await this.changeable(access, id);
    await this.db.query(
      `UPDATE alerts SET resolved_at = now(), resolved_by = $2
       WHERE id = $1 AND resolved_at IS NULL`,
      [id, email],
    );
    this.dispatcher.wake();
    return alert;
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

  private async changeable(access: Access, id: string): Promise<Alert> {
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
