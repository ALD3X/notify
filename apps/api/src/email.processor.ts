import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { type NotificationRow, NotifyService } from './notify.service.js';
import { parseSender } from './sender.js';

interface EmailJob {
  id: string;
  /** SendGrid a accepté l'email, il ne reste qu'à l'enregistrer. */
  accepted?: boolean;
  /** Un essai est resté sans réponse : l'email est peut-être parti. */
  unconfirmed?: boolean;
}

// Avec ces erreurs, la connexion n'a pas abouti : SendGrid n'a rien reçu.
const NOT_CONNECTED = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);

@Processor('email', { concurrency: 5 })
export class EmailProcessor extends WorkerHost {
  private readonly log = new Logger('email');

  constructor(private readonly service: NotifyService) {
    super();
  }

  async process(job: Job<EmailJob>) {
    const n = await this.service.loadPending(job.data.id);
    if (!n) return;

    if (process.env.DRY_RUN === 'true') {
      this.log.log(`[DRY_RUN] ${n.app_id} → ${n.recipient} : ${n.title}`);
    } else if (!job.data.accepted) {
      await this.send(job, n);
    }

    try {
      await this.service.mark(n.id, 'sent', job.attemptsMade + 1);
    } catch (e) {
      // L'email est parti : le prochain essai ne refera que cette écriture.
      await job.updateData({ ...job.data, accepted: true });
      throw e;
    }
  }

  private async send(job: Job<EmailJob>, n: NotificationRow) {
    const api = process.env.SENDGRID_API_URL || 'https://api.sendgrid.com';
    let res: Response;
    try {
      res = await fetch(`${api}/v3/mail/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: n.recipient }] }],
          from: parseSender(n.email_from),
          subject: n.title,
          content: [{ type: 'text/html', value: n.body }],
          categories: [n.app_id], // permet de filtrer par app dans SendGrid
          custom_args: { notification_id: n.id }, // renvoyé par le webhook de suivi
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      const { name, cause } = e as Error & { cause?: { code?: string } };
      const code = cause?.code ?? name;
      if (NOT_CONNECTED.has(code)) {
        throw new Error(`SendGrid est injoignable (${code})`);
      }
      // SendGrid n'a pas de clé anti-doublon. Sans réponse, on ne réessaie
      // qu'une fois : au pire, l'email arrive en deux exemplaires.
      const message = `SendGrid n'a pas confirmé l'envoi (${code})`;
      if (job.data.unconfirmed) throw new UnrecoverableError(message);
      await job.updateData({ ...job.data, unconfirmed: true });
      throw new Error(message);
    }
    if (res.ok) return;

    const message = `SendGrid ${res.status} : ${reason(await res.text())}`;
    const retry =
      res.status >= 500 ||
      res.status === 429 ||
      // Après trop de requêtes invalides, tout le compte est bloqué quelques minutes.
      message.includes('temporarily blocked');
    throw retry ? new Error(message) : new UnrecoverableError(message);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<EmailJob> | undefined, err: Error) {
    return this.service.recordFailure(job, err);
  }
}

/** SendGrid détaille ses erreurs en JSON : { errors: [{ message, field }] }. */
function reason(body: string): string {
  try {
    const { errors } = JSON.parse(body) as {
      errors: { message: string; field?: string | null }[];
    };
    return errors
      .map((e) => (e.field ? `${e.message} (${e.field})` : e.message))
      .join(', ');
  } catch {
    return body.slice(0, 300);
  }
}
