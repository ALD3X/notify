import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { AlertsService } from './alerts/alerts.service.js';
import { type Diagnosis, diagnose } from './fcm-errors.js';
import { FcmService } from './fcm.service.js';
import { type Device, NotifyService } from './notify.service.js';

/** Au retry, le job retient les appareils restants et le nombre déjà servi. */
type PushJob = { id: string; devices?: Device[]; delivered?: number };

// Comme pour les emails, c'est surtout l'attente de Firebase.
@Processor('push', { concurrency: 20 })
export class PushProcessor extends WorkerHost {
  private readonly log = new Logger('push');

  constructor(
    private readonly service: NotifyService,
    private readonly fcm: FcmService,
    private readonly alerts: AlertsService,
  ) {
    super();
  }

  async process(job: Job<PushJob>) {
    const n = await this.service.loadPending(job);
    if (!n) return;
    const attempt = job.attemptsMade + 1;

    const devices =
      job.data.devices ?? (await this.service.devicesOf(n.app_id, n.user_id));
    if (!devices.length) {
      await this.service.mark(n.id, 'skipped', attempt, 'Aucun appareil enregistré');
      return;
    }

    if (process.env.DRY_RUN === 'true') {
      this.log.log(
        `[DRY_RUN] ${n.app_id} → ${devices.length} appareil(s) : ${n.title}`,
      );
      await this.service.mark(n.id, 'sent', attempt);
      return;
    }

    const messaging = await this.fcm.messaging(n.app_id).catch(async (e) => {
      // La clé manque ou ne se lit plus : aucun push de l'app ne partira.
      if (e instanceof UnrecoverableError) await this.warn(n.app_id, 'project', e.message);
      throw e;
    });
    let delivered = job.data.delivered ?? 0;
    const failures: ({ device: Device } & Diagnosis)[] = [];

    // FCM accepte 500 messages par appel.
    for (let i = 0; i < devices.length; i += 500) {
      const batch = devices.slice(i, i + 500);
      const { responses } = await messaging.sendEach(
        batch.map(({ id, isFid }) => ({
          ...(isFid ? { fid: id } : { token: id }),
          notification: { title: n.title, body: n.body },
          // Identifiants pour ouvrir le bon écran (FCM n'accepte que des chaînes).
          data: { event: n.event, notificationId: n.id, ...(n.link && { link: n.link }) },
          ...expiry(n.expires_at),
        })),
      );
      responses.forEach((r, k) => {
        if (r.success) delivered++;
        else failures.push({ device: batch[k], ...diagnose(r.error) });
      });
    }

    // Même si d'autres appareils ont été servis : sinon, personne ne le saurait.
    const refused = failures.find((f) => f.setting);
    if (refused) await this.warn(n.app_id, refused.setting!, refused.reason);

    const gone = failures.filter((f) => f.gone);
    if (gone.length) {
      await this.service.removeDevices(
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
      await this.service.mark(n.id, 'sent', attempt);
    } else if (gone.length === failures.length) {
      await this.service.mark(n.id, 'skipped', attempt, "L'app a été désinstallée");
    } else {
      const reasons = failures.filter((f) => !f.gone).map((f) => f.reason);
      throw new UnrecoverableError([...new Set(reasons)].join(', '));
    }
  }

  private warn(app: string, setting: 'project' | 'apns', reason: string) {
    const fix = 'Rouvrez « Configurer les push » dans les réglages de cette app.';
    return this.alerts.found({
      app,
      key: setting === 'project' ? 'refused:push' : 'refused:apns',
      level: 'error',
      title:
        setting === 'project'
          ? 'Firebase refuse les push de cette app, aucun ne part'
          : "Des push n'arrivent plus sur iPhone ou dans le navigateur",
      detail: `Cause : ${reason}. ${fix}`,
    });
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<PushJob> | undefined, err: Error) {
    return this.service.recordFailure(job, err);
  }
}

/** Passé ce délai, un téléphone éteint ou un navigateur fermé ne reçoit plus le push. */
function expiry(at: Date | null) {
  if (!at) return {};
  const seconds = Math.max(0, Math.round((at.getTime() - Date.now()) / 1_000));
  return {
    android: { ttl: seconds * 1_000 },
    webpush: { headers: { TTL: String(seconds) } },
    apns: { headers: { 'apns-expiration': String(Math.floor(at.getTime() / 1_000)) } },
  };
}
