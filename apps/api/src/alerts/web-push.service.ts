import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { SecretBox } from '../secret-box.js';
import { parseSender } from '../sender.js';
import type { toPush } from './compose.js';

/** L'abonnement d'un navigateur, tel que PushSubscription le décrit. */
export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface Device {
  id: string;
  name: string;
  addedAt: Date;
}

const OWNER = 'web-push'; // lie la clé chiffrée à cet usage
const DAY = 24 * 3600;

/**
 * Les services de push des navigateurs. L'adresse vient du navigateur de la personne : sans
 * cette liste, elle pourrait faire appeler n'importe quelle adresse du réseau par l'API.
 */
const PUSH_SERVICES = ['googleapis.com', 'google.com', 'mozilla.com', 'apple.com', 'windows.com'];

export const isPushService = (endpoint: string): boolean => {
  const url = URL.parse(endpoint);
  return (
    url?.protocol === 'https:' &&
    PUSH_SERVICES.some((domain) => url.hostname.endsWith(`.${domain}`))
  );
};

export const NEEDS_ENCRYPTION_KEY =
  "Ajoutez d'abord la variable ENCRYPTION_KEY à l'API, comme expliqué dans le README.";

/**
 * Les push d'alerte, par le protocole standard des navigateurs. Ils ne passent pas par
 * Firebase, pour arriver même quand c'est lui qui pose problème.
 */
@Injectable()
export class WebPushService {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly db: Pool) {}

  /** À donner au navigateur pour qu'il s'abonne. null si le service ne peut pas garder de clé. */
  async publicKey(): Promise<string | null> {
    return this.box && (await this.keys(this.box)).publicKey;
  }

  async devices(email: string): Promise<Device[]> {
    const { rows } = await this.db.query<Device>(
      `SELECT id, name, added_at AS "addedAt" FROM alert_devices
       WHERE email = $1 ORDER BY added_at`,
      [email],
    );
    return rows;
  }

  /** Ajoute un navigateur, une fois qu'un premier push lui est bien parti. */
  async add(email: string, name: string, subscription: Subscription): Promise<{ id: string }> {
    if (!isPushService(subscription.endpoint)) {
      throw new BadRequestException('Le service de push de ce navigateur est inconnu.');
    }
    const welcome = {
      title: 'Alertes activées',
      body: 'Les alertes arriveront ici.',
      tag: 'bienvenue',
      path: '/alerts',
    };
    try {
      if (await this.post(subscription, welcome)) {
        const { rows } = await this.db.query<{ id: string }>(
          `INSERT INTO alert_devices (email, name, endpoint, p256dh, auth)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (endpoint) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name,
             p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, added_at = now()
           RETURNING id`,
          [email, name, subscription.endpoint, subscription.p256dh, subscription.auth],
        );
        return rows[0];
      }
    } catch (e) {
      throw new BadRequestException(`Le push d'essai n'est pas parti : ${(e as Error).message}.`);
    }
    throw new BadRequestException("Ce navigateur n'est plus abonné. Recommencez.");
  }

  async remove(email: string, id: string) {
    await this.db.query('DELETE FROM alert_devices WHERE email = $1 AND id = $2', [email, id]);
  }

  /** Envoie à tous les navigateurs de la personne. Il suffit qu'un seul le reçoive. */
  async send(email: string, message: ReturnType<typeof toPush>) {
    const { rows } = await this.db.query<Subscription & { id: string }>(
      'SELECT id, endpoint, p256dh, auth FROM alert_devices WHERE email = $1',
      [email],
    );
    const results = await Promise.allSettled(
      rows.map(async ({ id, ...subscription }) => {
        const known = await this.post(subscription, message);
        if (!known) await this.remove(email, id);
      }),
    );
    const failed = results.flatMap((r) => (r.status === 'rejected' ? r.reason : []));
    if (failed.length && failed.length === results.length) throw failed[0];
  }

  /** Renvoie faux si le navigateur s'est désabonné. */
  private async post(
    { endpoint, p256dh, auth }: Subscription,
    message: ReturnType<typeof toPush>,
  ): Promise<boolean> {
    if (!this.box) throw new Error(NEEDS_ENCRYPTION_KEY);
    const keys = await this.keys(this.box);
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

  /** La clé du dashboard. Elle est créée au premier besoin, puis ne change plus. */
  private async keys(box: SecretBox) {
    const read = () =>
      this.db.query<{ publicKey: string; sealed: Buffer | null; from: string | null }>(
        `SELECT push_public_key AS "publicKey", push_private_key AS sealed, email_from AS "from"
         FROM settings`,
      );
    let [{ publicKey, sealed, from }] = (await read()).rows;
    // Un contact est obligatoire dans le protocole, pour joindre l'expéditeur en cas d'abus.
    const contact = `mailto:${from ? parseSender(from).email : 'notifications@example.com'}`;
    if (sealed) {
      try {
        return { publicKey, privateKey: box.open(sealed, OWNER), contact };
      } catch {
        // ENCRYPTION_KEY a changé : les abonnements faits avec l'ancienne clé sont perdus.
        await this.db.query('DELETE FROM alert_devices');
      }
    }
    const created = generateVAPIDKeys();
    // Si un autre serveur vient d'en créer une, c'est la sienne qui compte.
    await this.db.query(
      `UPDATE settings SET push_public_key = $1, push_private_key = $2
       WHERE push_private_key IS NOT DISTINCT FROM $3`,
      [created.publicKey, box.seal(created.privateKey, OWNER), sealed],
    );
    [{ publicKey, sealed }] = (await read()).rows;
    return { publicKey, privateKey: box.open(sealed!, OWNER), contact };
  }
}
