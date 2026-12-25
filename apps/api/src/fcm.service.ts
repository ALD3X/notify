import { Injectable } from '@nestjs/common';
import type { Messaging } from 'firebase-admin/messaging';
import { connect } from './firebase/check.js';
import { FirebaseKeys } from './firebase/keys.service.js';

/** Une clé Firebase par app : déposée dans le dashboard, sinon <FCM_DIR>/<appId>.json. */
@Injectable()
export class FcmService {
  private readonly cache = new Map<string, { key: string; messaging: Messaging }>();

  constructor(private readonly keys: FirebaseKeys) {}

  async messaging(appId: string): Promise<Messaging> {
    const account = await this.keys.account(appId);
    // La clé est relue à chaque envoi : une fois remplacée, la nouvelle sert dès
    // le message suivant, sur tous les serveurs et sans redémarrage.
    const cached = this.cache.get(appId);
    if (cached?.key === account.privateKey) return cached.messaging;
    const messaging = connect(account);
    this.cache.set(appId, { key: account.privateKey, messaging });
    return messaging;
  }
}
