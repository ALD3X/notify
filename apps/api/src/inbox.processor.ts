import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { NotifyService } from './notify.service.js';

/**
 * Affiche dans la cloche ce qui attendait une date ou la reprise de l'app. Le reste y est dès
 * la demande : il n'y a rien à envoyer.
 */
@Processor('inbox', { concurrency: 10 })
export class InboxProcessor extends WorkerHost {
  constructor(private readonly service: NotifyService) {
    super();
  }

  async process(job: Job<{ id: string }>) {
    const n = await this.service.loadPending(job);
    if (n) await this.service.mark(n.id, 'sent', job.attemptsMade + 1);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<{ id: string }> | undefined, err: Error) {
    return this.service.recordFailure(job, err);
  }
}
