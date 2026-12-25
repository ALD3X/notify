import { Injectable } from '@nestjs/common';
import { generateRequestDetails } from 'web-push';
import { SecretBox } from '../../secret-box.js';
import { toPush } from '../compose.js';
import { NEEDS_ENCRYPTION_KEY, WebPushKeys } from './keys.service.js';
import { DAY, type Subscription } from './subscription.js';

@Injectable()
export class WebPushSender {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly vapid: WebPushKeys) {}

  /** Renvoie faux si le navigateur s'est désabonné. */
  async post(
    { endpoint, p256dh, auth }: Subscription,
    message: ReturnType<typeof toPush>,
  ): Promise<boolean> {
    if (!this.box) throw new Error(NEEDS_ENCRYPTION_KEY);
    const keys = await this.vapid.keys(this.box);
    const { headers, body } = generateRequestDetails(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify(message),
      {
        TTL: DAY, // au-delà, un téléphone éteint ne reçoit plus une vieille alerte
        urgency: 'high',
        vapidDetails: { subject: keys.contact, ...keys },
      },
    );
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: headers as Record<string, string>,
      body: new Uint8Array(body),
      redirect: 'manual', // suivre mènerait hors des adresses permises
      signal: AbortSignal.timeout(10_000),
    }).catch((e) => {
      throw new Error(`${new URL(endpoint).host} est injoignable (${e.cause?.code ?? e.name})`);
    });
    if (res.status === 404 || res.status === 410) return false;
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      throw new Error(`${new URL(endpoint).host} a répondu ${res.status} ${detail}`.trim());
    }
    return true;
  }
}
