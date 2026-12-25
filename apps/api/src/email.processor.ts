import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { AlertsService } from './alerts/alerts.service.js';
import { compose, LOGO } from './email.js';
import { type MailError, sendMail, type Sent } from './mail.js';
import { type NotificationRow, NotifyService } from './notify.service.js';
import { PreferencesService } from './preferences.service.js';
import { StyleService } from './style.service.js';

interface EmailJob {
  id: string;
  /** L'email est parti, il ne reste qu'à l'enregistrer. */
  accepted?: Sent;
  /** Un essai est resté sans réponse : l'email est peut-être parti. */
  unconfirmed?: boolean;
}

/** Les messageries y prennent leur bouton « Se désinscrire ». */
const unsubscribe = (page: string) => ({
  'List-Unsubscribe': `<${page}/unsubscribe>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});

// Un envoi passe son temps à attendre SendGrid, 150 ms environ. À 20 à la fois, ce que la nuit a
// retenu part vite à l'ouverture : plus de 100 emails par seconde et par serveur.
@Processor('email', { concurrency: 20 })
export class EmailProcessor extends WorkerHost {
  private readonly log = new Logger('email');

  constructor(
    private readonly service: NotifyService,
    private readonly style: StyleService,
    private readonly preferences: PreferencesService,
    private readonly alerts: AlertsService,
  ) {
    super();
  }

  async process(job: Job<EmailJob>) {
    const n = await this.service.loadPending(job);
    if (!n) return;

    let sent = job.data.accepted;
    if (process.env.DRY_RUN === 'true') {
      this.log.log(`[DRY_RUN] ${n.app_id} → ${n.recipient} : ${n.title}`);
    } else {
      sent ??= await this.send(job, n);
    }

    try {
      await this.service.mark(n.id, 'sent', job.attemptsMade + 1, sent?.cause, sent?.via);
    } catch (e) {
      // L'email est parti : le prochain essai ne refera que cette écriture.
      await job.updateData({ ...job.data, accepted: sent });
      throw e;
    }
  }

  private async send(job: Job<EmailJob>, n: NotificationRow): Promise<Sent> {
    const style = await this.style.get(n.app_id);
    const manage = n.optional
      ? await this.preferences.link(n.app_id, n.user_id, n.event)
      : null;
    const { html, text } = compose(n, style, manage);
    const logo =
      style.logo && html.includes(LOGO)
        ? await this.style.logo(n.app_id, style.logo.updatedAt)
        : null;
    try {
      return await sendMail({
        to: n.recipient!,
        from: style.from,
        replyTo: style.replyTo,
        subject: n.title,
        html,
        text,
        logo,
        headers: manage ? unsubscribe(manage) : undefined,
        category: n.app_id,
        notificationId: n.id,
      });
    } catch (e) {
      const { message, failure, status } = e as MailError;
      if (failure === 'unconfirmed') {
        // SendGrid n'a pas de clé anti-doublon. Sans réponse, on ne réessaie
        // qu'une fois : au pire, l'email arrive en deux exemplaires.
        if (job.data.unconfirmed) throw new UnrecoverableError(message);
        await job.updateData({ ...job.data, unconfirmed: true });
      }
      if (failure !== 'refused') throw e;
      await this.warn(n.app_id, message, status);
      throw new UnrecoverableError(message);
    }
  }

  /** Un réglage est en cause, pas ce message : les suivants échoueront aussi. */
  private async warn(app: string, message: string, status?: number) {
    if (status === 401) {
      await this.alerts.found({
        app: null,
        key: 'refused:email',
        level: 'critical',
        title: "SendGrid refuse la clé du service, aucun email ne part",
        detail: `${message}. Vérifiez SENDGRID_API_KEY, et le crédit d'envois du compte SendGrid.`,
      });
    } else if (status === 403) {
      await this.alerts.found({
        app,
        key: 'refused:email',
        level: 'error',
        title: "SendGrid refuse l'expéditeur, aucun email ne part",
        detail: `${message}. Vérifiez l'adresse de l'expéditeur, et que son domaine est authentifié dans SendGrid.`,
      });
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<EmailJob> | undefined, err: Error) {
    return this.service.recordFailure(job, err);
  }
}
