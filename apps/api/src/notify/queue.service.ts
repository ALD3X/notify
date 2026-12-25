import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { type Channel, CHANNELS } from './notification.js';

/** Un message à mettre en file, et le nombre de messages que son app y a déjà. */
export interface Waiting {
  id: string;
  rank: number;
  /** Pas avant cette date. */
  dueAt?: Date | null;
}

/**
 * Plus une app a de messages en attente, plus les suivants passent tard : un envoi en
 * masse ne retarde pas les autres apps. BullMQ traite d'abord les plus petits nombres.
 */
export const priority = (rank: number) => 1 + Math.floor(Math.min(rank, 1_000_000) / 20);

/** Les files de Redis. Postgres fait foi : ce qui manque ici y est remis. */
@Injectable()
export class QueueService {
  private readonly log = new Logger('notify');

  constructor(
    @InjectQueue('email') private readonly emailQueue: Queue,
    @InjectQueue('push') private readonly pushQueue: Queue,
    @InjectQueue('inbox') private readonly inboxQueue: Queue,
  ) {}

  private queue(channel: Channel) {
    return { email: this.emailQueue, push: this.pushQueue, inbox: this.inboxQueue }[channel];
  }

  /**
   * Met des notifications en file. BullMQ ignore celles qui y sont déjà (jobId = id).
   * Si Redis ne répond pas en 2 s, on n'attend pas plus : elles sont enregistrées
   * dans Postgres et MaintenanceService les remettra en file.
   */
  async enqueue(channel: Channel, messages: Waiting[]) {
    const added = this.queue(channel)
      .addBulk(
        messages.map(({ id, rank, dueAt }) => ({
          name: channel,
          data: { id },
          opts: {
            jobId: id,
            priority: priority(rank),
            delay: Math.max(0, (dueAt?.getTime() ?? 0) - Date.now()),
          },
        })),
      )
      .catch((e) => this.log.warn(`Mise en file différée : ${e.message}`));
    await Promise.race([added, sleep(2_000, undefined, { ref: false })]);
  }

  /** Remet en file des messages que Redis connaît peut-être déjà, à une autre date. */
  async relaunch(messages: { id: string; channel: Channel; dueAt: Date | null }[]) {
    for (const channel of CHANNELS) {
      const ranked = messages
        .filter((message) => message.channel === channel)
        .map(({ id, dueAt }, rank) => ({ id, rank, dueAt }));
      for (let i = 0; i < ranked.length; i += 1_000) {
        const page = ranked.slice(i, i + 1_000);
        await this.dropJobs(channel, page.map(({ id }) => id));
        await this.enqueue(channel, page);
      }
    }
  }

  /** Oublie un essai précédent : BullMQ refuserait sinon un message qu'il connaît déjà. */
  async dropJobs(channel: Channel, ids: string[]) {
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100).map((id) => this.queue(channel).remove(id));
      await Promise.race([
        Promise.allSettled(batch),
        sleep(2_000, undefined, { ref: false }),
      ]);
    }
  }

  /** Combien de messages Redis connaît. null s'il ne répond pas. */
  async known(channel: Channel): Promise<number | null> {
    const counts = this.queue(channel)
      .getJobCounts('waiting', 'prioritized', 'delayed', 'active')
      .then((c) => Object.values(c).reduce((sum, n) => sum + n, 0))
      .catch(() => null);
    return Promise.race([counts, sleep(2_000, null, { ref: false })]);
  }
}
