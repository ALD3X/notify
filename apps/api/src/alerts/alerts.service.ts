import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { MAX_REPORTED, type Problem } from './alert.js';
import { AlertDispatcher } from './dispatcher.service.js';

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
}
