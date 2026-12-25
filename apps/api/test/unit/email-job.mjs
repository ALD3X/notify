import { EmailProcessor } from '../../dist/email.processor.js';
import { EmailSender } from '../../dist/email.sender.js';

export const pending = {
  id: 'n1',
  app_id: 'boutique',
  recipient: 'lea@exemple.fr',
  title: 'Commande 42',
  body: '<p>Merci</p>',
  format: 'html',
  button: null,
  link: null,
  sender: null,
  provider: 'sendgrid',
  senders: ['support@boutique.fr', '@dvgroup.fr'],
};

export const style = {
  from: 'Ma Boutique <no-reply@boutique.fr>',
  name: 'Ma Boutique',
  color: '#17223e',
  footer: '',
  siteUrl: 'https://boutique.fr',
  replyTo: null,
  logo: null,
};
export const styles = { get: async () => style };

/**
 * Un job et un service en mémoire. marks garde ce qui serait écrit en base, sent ce que Microsoft
 * recevrait. turn : quand vient le tour de l'email dans sa boîte. fail : l'erreur de Microsoft.
 */
export function setup({ data = {}, row = pending, turn = null, fail } = {}) {
  const marks = [];
  const alerts = [];
  const sent = [];
  const job = {
    data: { id: 'n1', ...data },
    attemptsMade: 0,
    updateData: async (next) => (job.data = next),
    moveToDelayed: async (at) => (job.until = at),
  };
  const service = {
    loadPending: async () => row,
    mark: async (id, status, attempts, error, via) =>
      marks.push([id, status, attempts, ...(via ? [via] : [])]),
  };
  const microsoft = {
    turn: async () => turn,
    send: async (mailbox, mail) => {
      if (fail) throw fail;
      sent.push({ mailbox, ...mail });
    },
  };
  const found = async (problem) => alerts.push(problem);
  const sender = new EmailSender(styles, {}, { found }, microsoft, microsoft, null);
  const run = () => new EmailProcessor(service, service, sender).process(job);
  return { job, marks, alerts, sent, run };
}
