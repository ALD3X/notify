import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { transaction } from '../db.js';
import { isLink } from '../link.js';
import { type Channel, NotifyService, type Status } from '../notify.service.js';

/** title = objet de l'email ou titre du push. */
export type Content = { title: string; body: string };

/** Ce qu'une app envoie pour un événement. Un canal à null n'est pas envoyé. */
export interface MessageInput {
  /** Part à toute heure, même en dehors des horaires de l'app. */
  anytime: boolean;
  /** La page à ouvrir : /commandes/{{numero}}, ou une adresse complète. */
  link: string | null;
  email: Content | null;
  push: Content | null;
}

export interface Message extends MessageInput {
  event: string;
}

export interface TestInput {
  email?: string;
  userId?: string;
  data?: Record<string, unknown>;
}

const CHANNELS = ['email', 'push'] as const;

type TestResult = { channel: Channel; status: Status; error: string | null };

@Injectable()
export class MessagesService {
  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
  ) {}

  async list(appId: string): Promise<Message[]> {
    const { rows } = await this.db.query<{
      event: string;
      anytime: boolean;
      link: string | null;
      contents: Partial<Record<Channel, Content>>;
    }>(
      `SELECT t.event, COALESCE(m.anytime, false) AS anytime, m.link,
         json_object_agg(t.channel, json_build_object('title', t.title, 'body', t.body)) AS contents
       FROM templates t LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       WHERE t.app_id = $1
       GROUP BY t.event, m.app_id, m.event ORDER BY t.event`,
      [appId],
    );
    return rows.map(({ contents: { email = null, push = null }, ...message }) => ({
      ...message,
      email,
      push,
    }));
  }

  /** Remplace le message d'un événement. */
  async save(appId: string, event: string, message: MessageInput) {
    const contents = CHANNELS.flatMap((channel) => {
      const content = message[channel];
      return content ? [{ channel, ...content }] : [];
    });
    if (!contents.length) {
      throw new BadRequestException('Activez au moins un canal : email ou push.');
    }
    const link = message.link?.trim() || null;
    if (link && !isLink(link)) {
      throw new BadRequestException(
        'Le lien commence par / pour une page de votre site, ou par une adresse complète, comme https://boutique.fr.',
      );
    }
    await transaction(this.db, async (tx) => {
      const { rowCount } = await tx.query(
        `INSERT INTO messages (app_id, event, anytime, link)
         SELECT id, $2, $3, $4 FROM apps WHERE id = $1
         ON CONFLICT (app_id, event)
           DO UPDATE SET anytime = EXCLUDED.anytime, link = EXCLUDED.link`,
        [appId, event, message.anytime, link],
      );
      if (!rowCount) throw new NotFoundException(`L'app « ${appId} » n'existe pas.`);
      await tx.query('DELETE FROM templates WHERE app_id = $1 AND event = $2', [appId, event]);
      await tx.query(
        `INSERT INTO templates (app_id, event, channel, title, body)
         SELECT $1, $2, t.channel, t.title, t.body
         FROM json_to_recordset($3) AS t (channel text, title text, body text)`,
        [appId, event, JSON.stringify(contents)],
      );
    });
  }

  /** Renvoie faux si le message n'existait plus. */
  async remove(appId: string, event: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `WITH settings AS (DELETE FROM messages WHERE app_id = $1 AND event = $2)
       DELETE FROM templates WHERE app_id = $1 AND event = $2`,
      [appId, event],
    );
    return Boolean(rowCount);
  }

  /**
   * Un vrai envoi, par le même chemin que ceux des apps. On attend le premier
   * essai pour pouvoir afficher l'erreur éventuelle.
   */
  async test(appId: string, event: string, { email, userId, data }: TestInput) {
    const sent = await this.notify.notify(
      appId,
      {
        userId: userId || 'test',
        event,
        idempotencyKey: `test:${randomUUID()}`,
        email: email || undefined,
        data,
      },
      true,
    );
    const ids = sent.flatMap((s) => s.id ?? []);
    let results: TestResult[] = [];
    for (const deadline = Date.now() + 8_000; ; ) {
      const { rows } = await this.db.query<TestResult>(
        `SELECT channel, status, error FROM notifications
         WHERE id = ANY($1) ORDER BY channel`,
        [ids],
      );
      results = rows;
      const settled = rows.every((r) => r.status !== 'queued' || r.error);
      if (settled || Date.now() > deadline) break;
      await sleep(200);
    }
    return { dryRun: process.env.DRY_RUN === 'true', results };
  }
}
