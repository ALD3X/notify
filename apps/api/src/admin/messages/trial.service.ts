import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { NotifyService } from '../../notify.service.js';
import type { TestInput, TestResult } from './message.js';

@Injectable()
export class MessageTrials {
  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
  ) {}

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
