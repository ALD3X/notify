import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { DelayedError, Job, UnrecoverableError } from 'bullmq';
import { Pool } from 'pg';
import { AlertsService, type Problem } from './alerts/alerts.service.js';
import { compose, LOGO } from './email.js';
import { loadFiles } from './files.js';
import { type Mail, type MailError, sendMail, type Sent } from './mail.js';
import { MicrosoftService } from './microsoft.service.js';
import { type NotificationRow, NotifyService } from './notify.service.js';
import { PreferencesService } from './preferences.service.js';
import { allows, parseSender } from './sender.js';
import { StyleService } from './style.service.js';

interface EmailJob {
  id: string;
  /** L'email est parti, il ne reste qu'à l'enregistrer. */
  accepted?: Sent;
  /** Un essai est resté sans réponse : l'email est peut-être parti. */
  unconfirmed?: boolean;
  /** Il a attendu son tour dans sa boîte Microsoft : c'est à lui. */
  turn?: boolean;
}

/** Il part d'une boîte Microsoft 365 : celle que l'app a choisie, ou la sienne. */
const byMicrosoft = (n: NotificationRow) => n.sender !== null || n.provider === 'microsoft';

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
  private heavy = 0;
  private readonly queue: (() => void)[] = [];

  constructor(
    private readonly service: NotifyService,
    private readonly style: StyleService,
    private readonly preferences: PreferencesService,
    private readonly alerts: AlertsService,
    private readonly microsoft: MicrosoftService,
    private readonly db: Pool,
  ) {
    super();
  }

  async process(job: Job<EmailJob>) {
    const n = await this.service.loadPending(job);
    if (!n) return;

    let sent = job.data.accepted;
    if (process.env.DRY_RUN === 'true') {
      this.log.log(`[DRY_RUN] ${n.app_id} → ${n.recipient} : ${n.title}`);
      if (byMicrosoft(n)) sent = { via: 'microsoft', cause: null };
    } else {
      sent ??= n.with_files ? await this.oneOfFew(() => this.send(job, n)) : await this.send(job, n);
    }

    try {
      await this.service.mark(n.id, 'sent', job.attemptsMade + 1, sent?.cause, sent?.via);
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

  private async send(job: Job<EmailJob>, n: NotificationRow): Promise<Sent> {
    const style = await this.style.get(n.app_id);
    const mailbox = byMicrosoft(n) ? (n.sender ?? parseSender(style.from).email.toLowerCase()) : null;
    if (mailbox) await this.takeTurn(job, n, mailbox);
    const manage = n.optional
      ? await this.preferences.link(n.app_id, n.user_id, n.event)
      : null;
    const { html, text } = compose(n, style, manage);
    const logo =
      style.logo && html.includes(LOGO)
        ? await this.style.logo(n.app_id, style.logo.updatedAt)
        : null;
    const files = n.with_files ? await loadFiles(this.db, n.id) : [];
    if (!files) throw new UnrecoverableError('Ses pièces jointes sont déjà effacées');
    const mail: Mail = {
      to: n.recipient!,
      from: n.sender ?? style.from,
      // On répond à la personne qui a écrit, pas à l'app.
      replyTo: n.sender ? null : style.replyTo,
      subject: n.title,
      html,
      text,
      logo,
      files,
      headers: manage ? unsubscribe(manage) : undefined,
      category: n.app_id,
      notificationId: n.id,
    };
    try {
      if (!mailbox) return await sendMail(mail);
      await this.microsoft.send(mailbox, mail);
      return { via: 'microsoft', cause: null };
    } catch (e) {
      const { message, failure, setting } = e as MailError;
      if (failure === 'unconfirmed') {
        // Ni SendGrid ni Microsoft n'ont de clé anti-doublon. Sans réponse, on ne réessaie
        // qu'une fois : au pire, l'email arrive en deux exemplaires.
        if (job.data.unconfirmed) throw new UnrecoverableError(message);
        await job.updateData({ ...job.data, unconfirmed: true });
      }
      if (setting) {
        const problem = mailbox ? refusedByMicrosoft : refusedBySendGrid;
        await this.alerts.found(problem(n, message, setting));
      }
      if (failure !== 'refused') throw e;
      throw new UnrecoverableError(message);
    }
  }

  /**
   * Microsoft limite le rythme de chaque boîte. L'email attend son tour hors de la file : il
   * n'occupe pas de place, et ne perd pas d'essai.
   */
  private async takeTurn(job: Job<EmailJob>, n: NotificationRow, mailbox: string) {
    if (!allows(n.senders, mailbox)) {
      throw new UnrecoverableError("Cette app n'a plus le droit d'écrire depuis cette adresse");
    }
    const { turn, ...data } = job.data;
    // Son tour est venu. En cas d'échec, le prochain essai en prendra un autre.
    if (turn) return job.updateData(data);
    const at = await this.microsoft.turn(mailbox);
    if (!at) return;
    await job.updateData({ ...data, turn: true });
    await job.moveToDelayed(at.getTime(), job.token);
    throw new DelayedError();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<EmailJob> | undefined, err: Error) {
    return this.service.recordFailure(job, err);
  }
}

// Quand un réglage est en cause, et non ce message : les suivants échoueront aussi.
type Refusal = (n: NotificationRow, message: string, setting: 'key' | 'sender') => Problem;

const refusedBySendGrid: Refusal = (n, message, setting) =>
  setting === 'key'
    ? {
        app: null,
        key: 'refused:email',
        level: 'critical',
        title: 'SendGrid refuse la clé du service, aucun email ne part',
        detail: `${message}. Vérifiez SENDGRID_API_KEY, et le crédit d'envois du compte SendGrid.`,
      }
    : {
        app: n.app_id,
        key: 'refused:email',
        level: 'error',
        title: "SendGrid refuse l'expéditeur, aucun email ne part",
        detail: `${message}. Vérifiez l'adresse de l'expéditeur, et que son domaine est authentifié dans SendGrid.`,
      };

const refusedByMicrosoft: Refusal = (n, message, setting) => {
  if (setting === 'key') {
    return {
      app: null,
      key: 'refused:microsoft',
      level: 'critical',
      title: 'Les emails ne partent plus par Microsoft 365',
      detail: `${message}. Les emails qui passent par lui sont réessayés pendant 40 minutes environ : d'ici là, corrigez l'inscription dans le dashboard, page Microsoft 365.`,
    };
  }
  const check =
    "Vérifiez que c'est bien l'adresse de connexion d'un compte Microsoft 365, et que sa boîte fait partie de celles ouvertes au service.";
  return n.sender
    ? {
        app: n.app_id,
        key: 'refused:mailbox',
        level: 'error',
        title: "Microsoft 365 refuse une adresse d'envoi",
        // Sans dire laquelle : c'est souvent l'adresse d'une personne.
        detail: `${message}. ${check} Le journal dit de quelle adresse il s'agit.`,
      }
    : {
        app: n.app_id,
        key: 'refused:email',
        level: 'error',
        title: "Microsoft 365 refuse l'expéditeur, aucun email ne part",
        detail: `${message}. ${check}`,
      };
};
