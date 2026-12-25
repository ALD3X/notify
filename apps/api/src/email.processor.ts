import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { byMicrosoft, type EmailJob } from './email-job.js';
import { EmailSender } from './email.sender.js';
import { PendingService } from './notify/pending.service.js';
import { StatusService } from './notify/status.service.js';

// Un envoi passe son temps à attendre SendGrid, 150 ms environ. À 20 à la fois, ce que la nuit a
// retenu part vite à l'ouverture : plus de 100 emails par seconde et par serveur.
@Processor('email', { concurrency: 20 })
export class EmailProcessor extends WorkerHost {
  private readonly log = new Logger('email');
  private heavy = 0;
  private readonly queue: (() => void)[] = [];

  constructor(
    private readonly pending: PendingService,
    private readonly statuses: StatusService,
    private readonly sender: EmailSender,
  ) {
    super();
  }

  async process(job: Job<EmailJob>) {
    const n = await this.pending.loadPending(job);
    if (!n) return;

    let sent = job.data.accepted;
    if (process.env.DRY_RUN === 'true') {
      this.log.log(`[DRY_RUN] ${n.app_id} → ${n.recipient} : ${n.title}`);
      if (byMicrosoft(n)) sent = { via: 'microsoft', cause: null };
    } else {
      sent ??= n.with_files ? await this.oneOfFew(() => this.sender.send(job, n)) : await this.sender.send(job, n);
    }

    try {
      await this.statuses.mark(n.id, 'sent', job.attemptsMade + 1, sent?.cause, sent?.via);
    } catch (e) {
      // L'email est parti : le prochain essai ne refera que cette écriture.
      await job.updateData({ ...job.data, accepted: sent });
      throw e;
    }
  }

  /** Deux emails avec un fichier à la fois : vingt rempliraient la mémoire du serveur. */
  private async oneOfFew<T>(work: () => Promise<T>): Promise<T> {
    while (this.heavy >= 2) await new Promise<void>((resolve) => this.queue.push(resolve));
    this.heavy++;
    try {
      return await work();
    } finally {
      this.heavy--;
      this.queue.shift()?.();
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<EmailJob> | undefined, err: Error) {
    return this.statuses.recordFailure(job, err);
  }
}
