import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import type { toPush } from './compose.js';
import { WebPushSender } from './web-push/sender.service.js';
import { type Device, isPushService, type Subscription } from './web-push/subscription.js';

/**
 * Les push d'alerte, par le protocole standard des navigateurs. Ils ne passent pas par
 * Firebase, pour arriver même quand c'est lui qui pose problème.
 */
@Injectable()
export class WebPushService {
  constructor(
    private readonly db: Pool,
    private readonly sender: WebPushSender,
  ) {}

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
      if (await this.sender.post(subscription, welcome)) {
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
        const known = await this.sender.post(subscription, message);
        if (!known) await this.remove(email, id);
      }),
    );
    const failed = results.flatMap((r) => (r.status === 'rejected' ? r.reason : []));
    if (failed.length && failed.length === results.length) throw failed[0];
  }
}
