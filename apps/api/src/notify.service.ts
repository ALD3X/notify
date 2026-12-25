import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { readFiles } from './files.js';
import { MetricsService } from './metrics.service.js';
import type { Accepted, Recipient } from './notify/accepted.js';
import { LimitService } from './notify/limit.service.js';
import type { Channel } from './notify/notification.js';
import type { NotifyDto, NotifyManyDto } from './notify/notify.dto.js';
import { type CommonInput, readDate, readSender } from './notify/plan.js';
import { MessagePlans } from './notify/plans.service.js';
import { QueueService } from './notify/queue.service.js';
import { MessageWriter } from './notify/writer.service.js';

@Injectable()
export class NotifyService {
  private readonly log = new Logger('notify');

  constructor(
    private readonly db: Pool,
    private readonly metrics: MetricsService,
    private readonly limits: LimitService,
    private readonly queues: QueueService,
    private readonly plans: MessagePlans,
    private readonly writer: MessageWriter,
  ) {}

  /** urgent : un essai depuis le dashboard, qui n'attend pas l'ouverture des envois. */
  async notify(appId: string, dto: NotifyDto, urgent = false): Promise<Accepted[]> {
    const { userId, email, data, idempotencyKey: key, ...message } = dto;
    const [result] = await this.accept(appId, message, [{ userId, email, data, key }], urgent);
    return result;
  }

  /** Le même message à plusieurs personnes. Chacune a sa clé : un appel rejoué ne double rien. */
  async notifyMany(appId: string, { recipients, idempotencyKey, data, ...message }: NotifyManyDto) {
    const users = new Set(recipients.map(({ userId }) => userId));
    if (users.size < recipients.length) {
      throw new BadRequestException('Une personne est deux fois dans recipients');
    }
    const results = await this.accept(
      appId,
      message,
      recipients.map((r) => ({
        userId: r.userId,
        email: r.email,
        data: { ...data, ...r.data },
        key: `${idempotencyKey}:${r.userId}`,
      })),
    );
    return { results: recipients.map(({ userId }, i) => ({ userId, channels: results[i] })) };
  }

  /** Enregistre un message pour chaque personne et par canal, puis les met en file. */
  private async accept(
    appId: string,
    dto: CommonInput,
    recipients: Recipient[],
    urgent = false,
  ): Promise<Accepted[][]> {
    const { event, ttl = null } = dto;
    const sendAt = dto.sendAt ? readDate(dto.sendAt) : null;
    const templates = await this.plans.plan(appId, dto, sendAt, urgent);
    const sender = dto.from ? readSender(appId, dto.from, templates[0]) : null;
    const { paused, limit, provider } = templates[0];
    const files = readFiles(dto.attachments ?? [], sender !== null || provider === 'microsoft');
    if (paused) await this.limits.refuseFlood(appId);

    const refusals = await this.plans.refusals(appId, event, recipients);
    const request = { appId, event, ttl, sendAt, sender, files, refusals };
    const results: Accepted[][] = recipients.map(() => []);
    for (const t of templates) {
      const reached = recipients.flatMap((recipient, index) => {
        if (t.channel !== 'email' || recipient.email) return [{ ...recipient, index }];
        results[index].push({ channel: t.channel, status: 'skipped' });
        return [];
      });
      if (!reached.length) continue;
      await this.writer.write(request, t, reached, results);
      this.metrics.accepted(appId, t.channel, reached.length);
    }
    await this.limits.reportBlanks(appId, event, templates, recipients);
    if (limit && !paused) {
      // Les messages sont acceptés : un souci ici ne doit pas faire croire le contraire.
      await this.limits.checkLimit(appId, limit).catch((e) => this.log.error(e));
    }
    return results;
  }

  /** Renonce à un message qui n'est pas encore parti. Renvoie le nombre de canaux concernés. */
  async cancel(appId: string, idempotencyKey: string): Promise<number> {
    const { rows } = await this.db.query<{ id: string; channel: Channel }>(
      `UPDATE notifications SET status = 'canceled', error = 'Annulé par l''app'
       WHERE app_id = $1 AND idempotency_key = $2 AND status = 'queued' RETURNING id, channel`,
      [appId, idempotencyKey],
    );
    for (const { id, channel } of rows) await this.queues.dropJobs(channel, [id]);
    return rows.length;
  }
}
