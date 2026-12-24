import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Pool } from 'pg';
import { publicUrl } from './config.js';
import { transaction } from './db.js';
import type { Channel } from './notify.service.js';
import { SecretBox } from './secret-box.js';

/** Un message qu'une personne peut refuser, et ce qu'elle a choisi. */
export interface Preference {
  event: string;
  label: string;
  /** true : elle le reçoit. Un canal absent n'est pas utilisé par ce message. */
  channels: Partial<Record<Channel, boolean>>;
}

export interface Choice {
  event: string;
  channel: Channel;
  accepted: boolean;
}

/** À qui est un lien, et de quel message il vient. */
interface Owner {
  app: string;
  userId: string;
  event: string | null;
}

/** SQL : la personne $user a refusé ce message (alias m) par ce canal. */
export const refused = (user: string, channel: string) => `(m.label IS NOT NULL AND EXISTS (
  SELECT FROM opt_outs o WHERE o.app_id = m.app_id AND o.user_id = ${user}
    AND o.event = m.event AND o.channel = ${channel}))`;

/** Ce que chaque personne accepte de recevoir. */
@Injectable()
export class PreferencesService {
  private box?: Promise<SecretBox>;

  constructor(private readonly db: Pool) {}

  async list(appId: string, userId: string): Promise<Preference[]> {
    const { rows } = await this.db.query<Preference>(
      `SELECT m.event, m.label, json_object_agg(t.channel, o.event IS NULL) AS channels
       FROM messages m JOIN templates t ON t.app_id = m.app_id AND t.event = m.event
       LEFT JOIN opt_outs o ON o.app_id = m.app_id AND o.event = m.event
         AND o.channel = t.channel AND o.user_id = $2
       WHERE m.app_id = $1 AND m.label IS NOT NULL
       GROUP BY m.event, m.label ORDER BY m.label, m.event`,
      [appId, userId],
    );
    return rows;
  }

  async save(appId: string, userId: string, choices: Choice[]) {
    const known = await this.list(appId, userId);
    for (const { event, channel } of choices) {
      if (known.find((p) => p.event === event)?.channels[channel] === undefined) {
        throw new UnprocessableEntityException(
          `Le message « ${event} » ne peut pas être refusé par ce canal`,
        );
      }
    }
    await this.write(appId, userId, choices);
  }

  /** Une personne se désinscrit. Son refus vaut, même si le message a changé depuis. */
  async unsubscribe({ app, userId, event }: Owner) {
    if (event) await this.write(app, userId, [{ event, channel: 'email', accepted: false }]);
  }

  private async write(appId: string, userId: string, choices: Choice[]) {
    const params = [appId, userId, JSON.stringify(choices)];
    const wanted = 'json_to_recordset($3) AS c (event text, channel text, accepted boolean)';
    await transaction(this.db, async (tx) => {
      await tx.query(
        `DELETE FROM opt_outs o USING ${wanted}
         WHERE o.app_id = $1 AND o.user_id = $2 AND o.event = c.event
           AND o.channel = c.channel AND c.accepted`,
        params,
      );
      await tx.query(
        `INSERT INTO opt_outs (app_id, user_id, event, channel)
         SELECT a.id, $2, c.event, c.channel FROM apps a, ${wanted}
         WHERE a.id = $1 AND NOT c.accepted
         ON CONFLICT DO NOTHING`,
        params,
      );
    });
  }

  /**
   * La page où cette personne choisit, sans se connecter. Le lien est chiffré : il ne montre
   * pas qui elle est, et ne se devine pas. null si PUBLIC_URL n'est pas définie.
   */
  async link(app: string, userId: string, event: string | null = null): Promise<string | null> {
    const url = publicUrl();
    if (!url) return null;
    const token = (await this.key()).seal(JSON.stringify([app, userId, event]), 'preferences');
    return `${url}/preferences/${token.toString('base64url')}`;
  }

  async owner(token: string): Promise<Owner> {
    const box = await this.key();
    try {
      const sealed = Buffer.from(token, 'base64url');
      const [app, userId, event] = JSON.parse(box.open(sealed, 'preferences'));
      return { app, userId, event };
    } catch {
      throw new NotFoundException("Ce lien n'est pas valable.");
    }
  }

  private key() {
    this.box ??= this.db
      .query<{ key: Buffer }>('SELECT link_key AS key FROM settings')
      .then(({ rows }) => new SecretBox(rows[0].key));
    // Une panne de Postgres ne doit pas rester en mémoire.
    this.box.catch(() => (this.box = undefined));
    return this.box;
  }
}
