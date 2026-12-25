import { Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { CHANNELS } from '../../notify/notification.js';
import { listVersions, readVersion, remember } from '../versions.js';
import {
  type Content,
  DEFAULTS,
  type EmailInput,
  type Group,
  type Message,
  type MessageInput,
} from './message.js';

/** Les messages d'une app, en base, avec leurs versions. */
@Injectable()
export class MessageStore {
  constructor(private readonly db: Pool) {}

  async list(appId: string, db: Pool | PoolClient = this.db): Promise<Message[]> {
    const { rows } = await db.query<{
      event: string;
      anytime: boolean;
      link: string | null;
      label: string | null;
      group: Group | null;
      contents: { email?: EmailInput; push?: Content; inbox?: Content };
    }>(
      `SELECT t.event, COALESCE(m.anytime, false) AS anytime, m.link, m.label,
         CASE WHEN m.group_minutes IS NOT NULL THEN
           json_build_object('minutes', m.group_minutes, 'title', m.group_title) END AS "group",
         json_object_agg(t.channel, CASE t.channel
           WHEN 'email' THEN json_build_object(
             'title', t.title, 'body', t.body, 'format', t.format, 'button', t.button)
           ELSE json_build_object('title', t.title, 'body', t.body) END) AS contents
       FROM templates t LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       WHERE t.app_id = $1
       GROUP BY t.event, m.app_id, m.event ORDER BY t.event`,
      [appId],
    );
    return rows.map(({ contents: { email = null, push = null, inbox = null }, ...message }) => ({
      ...message,
      email,
      push,
      inbox,
    }));
  }

  /** Un message écrit avant l'arrivée des versions n'en a pas encore. */
  async rememberCurrent(tx: PoolClient, appId: string, events: string[]) {
    // Une seule modification à la fois : aucune version ne se perd entre deux.
    await tx.query('SELECT FROM apps WHERE id = $1 FOR NO KEY UPDATE', [appId]);
    for (const { event, ...message } of await this.list(appId, tx)) {
      if (events.includes(event)) await remember(tx, appId, event, message, null);
    }
  }

  async write(tx: PoolClient, appId: string, event: string, message: MessageInput) {
    const contents = CHANNELS.flatMap((channel) => {
      const content = message[channel];
      return content ? [{ channel, format: 'html', button: null, ...content }] : [];
    });
    await tx.query(
      `INSERT INTO messages (app_id, event, anytime, link, label, group_minutes, group_title)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (app_id, event) DO UPDATE
         SET anytime = EXCLUDED.anytime, link = EXCLUDED.link, label = EXCLUDED.label,
           group_minutes = EXCLUDED.group_minutes, group_title = EXCLUDED.group_title`,
      [
        appId,
        event,
        message.anytime,
        message.link,
        message.label,
        message.group?.minutes ?? null,
        message.group?.title ?? null,
      ],
    );
    await tx.query('DELETE FROM templates WHERE app_id = $1 AND event = $2', [appId, event]);
    await tx.query(
      `INSERT INTO templates (app_id, event, channel, title, body, format, button)
       SELECT $1, $2, t.* FROM json_to_recordset($3)
         AS t (channel text, title text, body text, format text, button text)`,
      [appId, event, JSON.stringify(contents)],
    );
  }

  versions(appId: string, event: string) {
    return listVersions(this.db, appId, event);
  }

  async version(appId: string, event: string, id: string): Promise<MessageInput> {
    const content = await readVersion(this.db, appId, event, id);
    if (!content) throw new NotFoundException("Cette version n'existe plus.");
    return { ...DEFAULTS, ...content };
  }
}
