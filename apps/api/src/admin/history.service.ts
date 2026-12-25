import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';

/** Tout ce qu'une personne peut changer. Le dashboard a une phrase pour chacune. */
export const ACTIONS = [
  'app.create',
  'app.delete',
  'app.sender',
  'app.senders',
  'app.pause',
  'app.resume',
  'app.discard',
  'app.limit',
  'app.hours',
  'app.style',
  'app.send-now',
  'app.resend',
  'key.create',
  'key.revoke',
  'message.save',
  'message.delete',
  'message.import',
  'message.test',
  'firebase.save',
  'firebase.remove',
  'firebase.apps',
  'firebase.web-push',
  'microsoft.save',
  'microsoft.remove',
  'microsoft.test',
  'sso.save',
  'sso.open',
  'sso.discard',
  'sso.required',
  'sso.optional',
  'sso.remove',
  'sso.groups',
  'two-factor.on',
  'two-factor.off',
  'two-factor.codes',
  'two-factor.policy',
  'user.invite',
  'user.group',
  'user.roles',
  'user.reset',
  'user.remove',
  'role.create',
  'role.update',
  'role.delete',
  'account.password',
  'alert.acknowledge',
  'alert.resolve',
  'rule.create',
  'rule.update',
  'rule.delete',
  'channel.create',
  'channel.delete',
  'alerting.settings',
] as const;
export type Action = (typeof ACTIONS)[number];

interface Subject {
  app?: string;
  /** Le message, la clé, la personne ou le rôle concerné. */
  target?: string;
  detail?: string;
}

export interface HistoryFilter {
  app?: string;
  email?: string;
  /** Dernière ligne de la page précédente. */
  before?: string;
}

const PAGE = 50;

/** Qui a fait quoi, et quand. */
@Injectable()
export class HistoryService {
  private readonly log = new Logger('history');

  constructor(private readonly db: Pool) {}

  /** L'action est déjà faite : ne pas pouvoir la noter ne doit pas la dire refusée. */
  async record(email: string, action: Action, { app, target, detail }: Subject = {}) {
    await this.db
      .query(
        `INSERT INTO history (email, action, app_id, target, detail)
         VALUES ($1, $2, $3, $4, $5)`,
        [email, action, app ?? null, target ?? null, detail ?? null],
      )
      .catch((e) => this.log.error(e));
  }

  async list({ app, email, before }: HistoryFilter) {
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id, at, email, action, app_id AS app, target, detail
       FROM history
       WHERE ($1::text IS NULL OR app_id = $1)
         AND ($2::text IS NULL OR email = $2)
         AND ($3::bigint IS NULL OR id < $3)
       ORDER BY id DESC LIMIT $4`,
      [app ?? null, email?.toLowerCase() ?? null, before ?? null, PAGE + 1],
    );
    const page = rows.slice(0, PAGE);
    return { rows: page, next: rows.length > PAGE ? page.at(-1)?.id : null };
  }
}
