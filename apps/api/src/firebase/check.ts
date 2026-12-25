import { randomUUID } from 'node:crypto';
import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getMessaging, Messaging } from 'firebase-admin/messaging';
import { diagnose, explain, type FcmError, orTimeout } from '../fcm-errors.js';
import type { ServiceAccount } from '../service-account.js';

export const connect = (account: ServiceAccount): Messaging =>
  getMessaging(initializeApp({ credential: cert(account) }, randomUUID()));

/**
 * Un envoi à blanc : Google contrôle la clé et ses droits, sans rien envoyer.
 * Renvoie false si Google est injoignable.
 */
export async function check(account: ServiceAccount): Promise<boolean> {
  const messaging = connect(account);
  try {
    const message = { topic: 'verification', notification: { title: 'Vérification' } };
    await orTimeout(messaging.send(message, true));
    return true;
  } catch (e) {
    if (diagnose(e as FcmError).retry) return false;
    throw explain(e, 'cette clé');
  } finally {
    await deleteApp(messaging.app);
  }
}
