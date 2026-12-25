import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { type Channel, CHANNELS } from './notification.js';
import { QueueService } from './queue.service.js';

@Injectable()
export class RequeueService {
  constructor(
    private readonly db: Pool,
    private readonly queues: QueueService,
  ) {}

  /**
   * Remet en file les messages qui attendent dans Postgres : ceux d'une app, après une
   * reprise, ou tous ceux qui attendent depuis deux minutes, si Redis les a perdus.
   */
  async enqueueWaiting(appId?: string) {
    const ranks = new Map<string, number>(); // par app et par canal
    for (let after: { at: string; id: string } | undefined; ; ) {
      // La date reste en texte : en JavaScript, elle perdrait ses microsecondes.
      const { rows } = await this.db.query<{
        id: string;
        app: string;
        channel: Channel;
        at: string;
        dueAt: Date | null;
      }>(
        `SELECT n.id, n.app_id AS app, n.channel, n.created_at::text AS at, n.due_at AS "dueAt"
         FROM notifications n JOIN apps a ON a.id = n.app_id
         WHERE n.status = 'queued' AND a.paused_at IS NULL
           AND ($1::text IS NULL AND COALESCE(n.queued_at, n.created_at) < now() - interval '2 minutes'
             OR n.app_id = $1)
           AND ($2::timestamptz IS NULL OR (n.created_at, n.id) > ($2, $3::uuid))
         ORDER BY n.created_at, n.id LIMIT 1000`,
        [appId ?? null, after?.at ?? null, after?.id ?? null],
      );
      for (const channel of CHANNELS) {
        const messages = rows
          .filter((row) => row.channel === channel)
          .map(({ id, app, dueAt }) => {
            const rank = ranks.get(app + channel) ?? 0;
            ranks.set(app + channel, rank + 1);
            return { id, rank, dueAt };
          });
        if (messages.length) await this.queues.enqueue(channel, messages);
      }
      if (rows.length < 1_000) return;
      after = rows.at(-1);
    }
  }
}
