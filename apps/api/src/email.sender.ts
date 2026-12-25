import { Injectable } from '@nestjs/common';
import { DelayedError, Job, UnrecoverableError } from 'bullmq';
import { Pool } from 'pg';
import { AlertsService } from './alerts/alerts.service.js';
import { byMicrosoft, type EmailJob, unsubscribe } from './email-job.js';
import { LOGO } from './email-page.js';
import { refusedByMicrosoft, refusedBySendGrid } from './email-refusals.js';
import { compose } from './email.js';
import { loadFiles } from './files.js';
import { MailError } from './mail-error.js';
import { type Mail, sendMail, type Sent } from './mail.js';
import { MicrosoftService } from './microsoft.service.js';
import { MailboxTurns } from './microsoft/turns.service.js';
import type { NotificationRow } from './notify/notification.js';
import { PreferencesService } from './preferences.service.js';
import { allows, parseSender } from './sender.js';
import { StyleService } from './style.service.js';

@Injectable()
export class EmailSender {
  constructor(
    private readonly style: StyleService,
    private readonly preferences: PreferencesService,
    private readonly alerts: AlertsService,
    private readonly microsoft: MicrosoftService,
    private readonly turns: MailboxTurns,
    private readonly db: Pool,
  ) {}

  async send(job: Job<EmailJob>, n: NotificationRow): Promise<Sent> {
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
    const at = await this.turns.turn(mailbox);
    if (!at) return;
    await job.updateData({ ...data, turn: true });
    await job.moveToDelayed(at.getTime(), job.token);
    throw new DelayedError();
  }
}
