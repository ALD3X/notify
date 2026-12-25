import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Pool } from 'pg';
import { alone, LOCKS } from '../db.js';
import { MINUTE } from '../time.js';
import { AlertsService } from './alerts.service.js';
import { AlertCloser } from './watch/closer.service.js';
import { ExpiryChecks } from './watch/expiry.service.js';
import { FailureChecks } from './watch/failures.service.js';
import { MailChecks } from './watch/mail.service.js';
import { RedisCheck } from './watch/redis.service.js';
import { TrackingChecks } from './watch/tracking.service.js';
import { VolumeChecks } from './watch/volume.service.js';
import { WaitingChecks } from './watch/waiting.service.js';

/** Cherche les problèmes chaque minute, sans attendre qu'une personne regarde le dashboard. */
@Injectable()
export class AlertWatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('alerts');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly db: Pool,
    private readonly alerts: AlertsService,
    private readonly closer: AlertCloser,
    private readonly server: RedisCheck,
    private readonly expiries: ExpiryChecks,
    private readonly mails: MailChecks,
    private readonly tracked: TrackingChecks,
    private readonly volumes: VolumeChecks,
    private readonly delays: WaitingChecks,
    private readonly failing: FailureChecks,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      this.running = this.check().catch((e) => this.log.error(e));
    }, MINUTE);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  async check() {
    await alone(this.db, LOCKS.watch, async () => {
      const results = await Promise.allSettled([
        this.failing.failures(),
        this.delays.waiting(),
        this.delays.paused(),
        this.volumes.volume(),
        this.volumes.repeats(),
        this.tracked.silence(),
        this.tracked.rejections(),
        this.mails.fallback(),
        this.mails.backup(),
        this.mails.mailboxes(),
        this.expiries.microsoftKey(),
        this.expiries.ssoKey(),
        this.server.redis(),
      ]);
      const problems = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      for (const problem of problems) await this.alerts.found(problem);
      const broken = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
      if (broken.length) {
        // Les autres recherches ont servi. Mais on ne sait plus ce qui est réglé, et le signe
        // de vie doit manquer : le service ne surveille plus tout.
        broken.forEach((e) => this.log.error(e));
        return;
      }
      await this.closer.close();
      if (!problems.some((p) => p.app === null && p.level === 'critical')) await this.heartbeat();
    });
  }

  /**
   * Le service ne peut pas signaler son propre arrêt. Une surveillance extérieure s'en
   * charge : elle s'inquiète quand cet appel ne vient plus.
   */
  private async heartbeat() {
    const url = process.env.HEARTBEAT_URL;
    if (!url) return;
    await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch((e) =>
      this.log.warn(`HEARTBEAT_URL est injoignable : ${e.message}`),
    );
  }
}
