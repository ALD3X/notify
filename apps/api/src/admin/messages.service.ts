import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { type Channel, NotifyService, type Status } from '../notify.service.js';
import type { Content } from './apps.service.js';

export interface TestInput {
  email?: string;
  userId?: string;
  data?: Record<string, unknown>;
}

type TestResult = { channel: Channel; status: Status; error: string | null };

@Injectable()
export class MessagesService {
  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
  ) {}

  /** Remplace le message d'un événement. Un canal absent n'est plus envoyé. */
  async save(
    appId: string,
    event: string,
    contents: Partial<Record<Channel, Content | null>>,
  ) {
    const channels = (['email', 'push'] as const).filter((c) => contents[c]);
    if (!channels.length) {
      throw new BadRequestException('Activez au moins un canal : email ou push.');
    }
    const { rowCount } = await this.db.query(
      `WITH removed AS (
         DELETE FROM templates
         WHERE app_id = $1 AND event = $2 AND channel <> ALL($3::text[])
       )
       INSERT INTO templates (app_id, event, channel, title, body)
       SELECT a.id, $2, t.* FROM apps a
       CROSS JOIN unnest($3::text[], $4::text[], $5::text[]) AS t
       WHERE a.id = $1
       ON CONFLICT (app_id, event, channel)
         DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body`,
      [
        appId,
        event,
        channels,
        channels.map((c) => contents[c]?.title),
        channels.map((c) => contents[c]?.body),
      ],
    );
    if (!rowCount) throw new NotFoundException(`L'app « ${appId} » n'existe pas.`);
  }

  /** Renvoie faux si le message n'existait plus. */
  async remove(appId: string, event: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'DELETE FROM templates WHERE app_id = $1 AND event = $2',
      [appId, event],
    );
    return Boolean(rowCount);
  }

  /**
   * Un vrai envoi, par le même chemin que ceux des apps. On attend le premier
   * essai pour pouvoir afficher l'erreur éventuelle.
   */
  async test(appId: string, event: string, { email, userId, data }: TestInput) {
    const sent = await this.notify.notify(appId, {
      userId: userId || 'test',
      event,
      idempotencyKey: `test:${randomUUID()}`,
      email: email || undefined,
      data,
    });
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
