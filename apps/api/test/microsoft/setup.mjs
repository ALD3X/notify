import { after } from 'node:test';
import { CLIENT_ID, SECRET, TENANT } from '../microsoft-registration.mjs';
import { fakeMicrosoft } from '../microsoft.mjs';
import { admin, send, start } from '../service.mjs';

export const microsoft = await fakeMicrosoft();
process.env.MICROSOFT_LOGIN_URL = microsoft.url;
process.env.MICROSOFT_GRAPH_URL = microsoft.url;
start(8);
after(() => microsoft.close());

export const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
export const registration = { tenant: TENANT, clientId: CLIENT_ID, secret: SECRET, expiresOn: day(180) };
export const link = async () => (await admin('GET', '/microsoft')).body.link;
export const open = (appId, ...senders) => admin('PUT', `/apps/${appId}/senders`, { senders });
/** Demande un email depuis cette boîte. */
export const write = (from, userId, more = {}) =>
  send('app1', { userId, email: `${userId}@exemple.fr`, from, ...more });
export const from = (mailbox) => microsoft.mails.filter((mail) => mail.mailbox === mailbox);
