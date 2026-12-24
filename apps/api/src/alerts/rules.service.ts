import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { transaction } from '../db.js';
import type { Level } from './level.js';

export interface RuleInput {
  name: string;
  active: boolean;
  /** À partir de ce niveau. */
  level: Level;
  /** Toutes les apps et le service lui-même. Sinon, ceux qui suivent. */
  everywhere: boolean;
  service: boolean;
  apps: string[];
  /** Attend ce délai, au cas où quelqu'un prenne l'alerte en charge. */
  afterMinutes: number;
  /** Puis relance à ce rythme, tant que personne ne l'a fait. */
  repeatMinutes: number | null;
  roles: string[];
  users: string[];
  byEmail: boolean;
  byPush: boolean;
  channels: string[];
}

export interface Rule extends RuleInput {
  id: string;
}

const notFound = () => new NotFoundException("Cette règle n'existe plus.");

/** Qui prévenir, de quoi, et comment. */
@Injectable()
export class RulesService {
  constructor(private readonly db: Pool) {}

  async list(): Promise<Rule[]> {
    const { rows } = await this.db.query<Rule>(
      `SELECT r.id, r.name, r.active, r.level, r.everywhere, r.service,
         ARRAY(SELECT app_id FROM alert_rule_apps ra WHERE ra.rule_id = r.id ORDER BY 1) AS apps,
         r.after_minutes AS "afterMinutes", r.repeat_minutes AS "repeatMinutes",
         ARRAY(SELECT role_id::text FROM alert_rule_targets t
           WHERE t.rule_id = r.id AND role_id IS NOT NULL) AS roles,
         ARRAY(SELECT email FROM alert_rule_targets t
           WHERE t.rule_id = r.id AND email IS NOT NULL ORDER BY 1) AS users,
         r.by_email AS "byEmail", r.by_push AS "byPush",
         ARRAY(SELECT channel_id::text FROM alert_rule_targets t
           WHERE t.rule_id = r.id AND channel_id IS NOT NULL) AS channels
       FROM alert_rules r ORDER BY r.level DESC, r.after_minutes, lower(r.name)`,
    );
    return rows;
  }

  async create(rule: RuleInput): Promise<{ id: string }> {
    check(rule);
    return transaction(this.db, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO alert_rules (name, active, level, everywhere, service, after_minutes,
           repeat_minutes, by_email, by_push)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        values(rule),
      );
      await this.link(tx, rows[0].id, rule);
      return rows[0];
    });
  }

  async update(id: string, rule: RuleInput) {
    check(rule);
    await transaction(this.db, async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE alert_rules SET name = $1, active = $2, level = $3, everywhere = $4, service = $5,
           after_minutes = $6, repeat_minutes = $7, by_email = $8, by_push = $9
         WHERE id = $10`,
        [...values(rule), id],
      );
      if (!rowCount) throw notFound();
      await tx.query('DELETE FROM alert_rule_apps WHERE rule_id = $1', [id]);
      await tx.query('DELETE FROM alert_rule_targets WHERE rule_id = $1', [id]);
      await this.link(tx, id, rule);
    });
  }

  /** Renvoie son nom. */
  async remove(id: string): Promise<string> {
    const { rows } = await this.db.query<{ name: string }>(
      'DELETE FROM alert_rules WHERE id = $1 RETURNING name',
      [id],
    );
    if (!rows[0]) throw notFound();
    return rows[0].name;
  }

  /** Une app, un rôle, une personne ou un salon supprimé entre-temps est ignoré. */
  private async link(tx: PoolClient, id: string, rule: RuleInput) {
    await tx.query(
      `INSERT INTO alert_rule_apps (rule_id, app_id) SELECT $1, id FROM apps WHERE id = ANY($2)`,
      [id, rule.everywhere ? [] : rule.apps],
    );
    await tx.query(
      `INSERT INTO alert_rule_targets (rule_id, role_id, email, channel_id)
       SELECT $1::uuid, id, NULL, NULL::uuid FROM roles WHERE id = ANY($2)
       UNION ALL
       SELECT $1, NULL, email, NULL FROM users WHERE email = ANY($3)
       UNION ALL
       SELECT $1, NULL, NULL, id FROM alert_channels WHERE id = ANY($4)`,
      [id, rule.roles, rule.users, rule.channels],
    );
  }
}

const values = (r: RuleInput) => [
  r.name,
  r.active,
  r.level,
  r.everywhere,
  r.everywhere || r.service,
  r.afterMinutes,
  r.repeatMinutes,
  r.byEmail,
  r.byPush,
];

/** Une règle qui ne préviendrait jamais personne est une erreur de saisie. */
function check(rule: RuleInput) {
  if (!rule.everywhere && !rule.service && !rule.apps.length) {
    throw new BadRequestException('Choisissez les apps que cette règle surveille.');
  }
  const people = rule.roles.length + rule.users.length;
  if (!people && !rule.channels.length) {
    throw new BadRequestException('Choisissez qui prévenir : des personnes, ou un salon.');
  }
  if (people && !rule.byEmail && !rule.byPush) {
    throw new BadRequestException('Choisissez comment prévenir ces personnes : email ou push.');
  }
}
