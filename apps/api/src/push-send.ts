import { Messaging } from 'firebase-admin/messaging';
import { diagnose, type Diagnosis } from './fcm-errors.js';
import type { Device, NotificationRow } from './notify/notification.js';

/** Un appareil qui n'a pas reçu le push, et pourquoi. */
export type PushFailure = { device: Device } & Diagnosis;

/** Envoie le push à ces appareils, et dit lesquels ne l'ont pas eu. */
export async function sendToDevices(messaging: Messaging, n: NotificationRow, devices: Device[]) {
  let delivered = 0;
  const failures: PushFailure[] = [];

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
  return { delivered, failures };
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
