import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { AlertsService } from './alerts/alerts.service.js';
import { FcmService } from './fcm.service.js';
import { DevicesService } from './notify/devices.service.js';
import type { Device } from './notify/notification.js';
import { PendingService } from './notify/pending.service.js';
import { StatusService } from './notify/status.service.js';
import { pushProblem } from './push-problem.js';
import { sendToDevices } from './push-send.js';

/** Au retry, le job retient les appareils restants et le nombre déjà servi. */
type PushJob = { id: string; devices?: Device[]; delivered?: number };

// Comme pour les emails, c'est surtout l'attente de Firebase.
@Processor('push', { concurrency: 20 })
export class PushProcessor extends WorkerHost {
  private readonly log = new Logger('push');

  constructor(
    private readonly pending: PendingService,
    private readonly devices: DevicesService,
    private readonly statuses: StatusService,
    private readonly fcm: FcmService,
    private readonly alerts: AlertsService,
  ) {
    super();
  }

  async process(job: Job<PushJob>) {
    const n = await this.pending.loadPending(job);
    if (!n) return;
    const attempt = job.attemptsMade + 1;

    const devices =
      job.data.devices ?? (await this.devices.devicesOf(n.app_id, n.user_id));
    if (!devices.length) {
      await this.statuses.mark(n.id, 'skipped', attempt, 'Aucun appareil enregistré');
      return;
    }

    if (process.env.DRY_RUN === 'true') {
      this.log.log(
        `[DRY_RUN] ${n.app_id} → ${devices.length} appareil(s) : ${n.title}`,
      );
      await this.statuses.mark(n.id, 'sent', attempt);
      return;
    }

    const messaging = await this.fcm.messaging(n.app_id).catch(async (e) => {
      // La clé manque ou ne se lit plus : aucun push de l'app ne partira.
      if (e instanceof UnrecoverableError) {
        await this.alerts.found(pushProblem(n.app_id, 'project', e.message));
      }
      throw e;
    });
    const { failures, ...now } = await sendToDevices(messaging, n, devices);
    const delivered = (job.data.delivered ?? 0) + now.delivered;

    // Même si d'autres appareils ont été servis : sinon, personne ne le saurait.
    const refused = failures.find((f) => f.setting);
    if (refused) {
      await this.alerts.found(pushProblem(n.app_id, refused.setting!, refused.reason));
    }

    const gone = failures.filter((f) => f.gone);
    if (gone.length) {
      await this.devices.removeDevices(
        n.app_id,
        gone.map((f) => f.device.id),
      );
    }

    const retry = failures.filter((f) => f.retry);
    const lastAttempt = attempt >= (job.opts.attempts ?? 1);
    if (retry.length && !(lastAttempt && delivered)) {
      await job.updateData({
        id: n.id,
        devices: retry.map((f) => f.device),
        delivered,
      });
      throw new Error(retry[0].reason);
    }

    // « Envoyé » = au moins un appareil servi.
    if (delivered) {
      await this.statuses.mark(n.id, 'sent', attempt);
    } else if (gone.length === failures.length) {
      await this.statuses.mark(n.id, 'skipped', attempt, "L'app a été désinstallée");
    } else {
      const reasons = failures.filter((f) => !f.gone).map((f) => f.reason);
      throw new UnrecoverableError([...new Set(reasons)].join(', '));
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<PushJob> | undefined, err: Error) {
    return this.statuses.recordFailure(job, err);
  }
}
