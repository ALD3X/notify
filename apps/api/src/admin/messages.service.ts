import { BadRequestException, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { transaction } from '../db.js';
import { isLink, isPage } from '../link.js';
import { CHANNELS } from '../notify/notification.js';
import { StyleService } from '../style.service.js';
import type { Message, MessageInput } from './messages/message.js';
import { MessageStore } from './messages/store.service.js';
import { remember } from './versions.js';

@Injectable()
export class MessagesService {
  constructor(
    private readonly db: Pool,
    private readonly style: StyleService,
    private readonly store: MessageStore,
  ) {}

  /** Remplace le message d'un événement. L'état d'avant reste dans ses versions. */
  save(appId: string, event: string, message: MessageInput, by: string) {
    return this.saveAll(appId, [{ event, ...message }], by);
  }

  /** Tous sont enregistrés, ou aucun. also s'écrit avec eux. */
  async saveAll(
    appId: string,
    messages: Message[],
    by: string,
    also?: (tx: PoolClient) => Promise<void>,
  ) {
    const { siteUrl } = await this.style.get(appId);
    const checked = messages.map((message) => this.check(appId, message, siteUrl));
    await transaction(this.db, async (tx) => {
      await this.store.rememberCurrent(tx, appId, messages.map(({ event }) => event));
      for (const { event, ...message } of checked) {
        await this.store.write(tx, appId, event, message);
        await remember(tx, appId, event, message, by);
      }
      await also?.(tx);
    });
  }

  /** Le message tel qu'il sera enregistré, ou l'erreur qui l'en empêche. */
  private check(appId: string, message: Message, siteUrl: string | null): Message {
    if (!CHANNELS.some((channel) => message[channel])) {
      throw new BadRequestException('Activez au moins un canal : email, push ou cloche.');
    }
    const link = message.link?.trim() || null;
    if (link && !isLink(link)) {
      throw new BadRequestException(
        'Le lien commence par / pour une page de votre site, ou par une adresse complète, comme https://boutique.fr.',
      );
    }
    // Un bouton qui n'ouvre rien ne serait pas affiché.
    if (message.email?.button && !link) {
      throw new BadRequestException('Le bouton a besoin d’une page à ouvrir.');
    }
    if (message.email?.button && link && isPage(link) && !siteUrl) {
      throw new BadRequestException({
        message:
          'Un email ne sait pas à quel site appartient cette page. Indiquez l’adresse du site dans l’habillage des emails, ou une adresse complète ici.',
        link: `/apps/${appId}/settings/style`,
      });
    }
    if (message.group && !message.email && !message.push) {
      throw new BadRequestException('Seuls un email ou un push se regroupent, pas la cloche.');
    }
    return { ...message, link, label: message.label?.trim() || null };
  }

  /** Ses versions restent. Renvoie faux si le message n'existait plus. */
  remove(appId: string, event: string): Promise<boolean> {
    return transaction(this.db, async (tx) => {
      await this.store.rememberCurrent(tx, appId, [event]);
      const { rowCount } = await tx.query(
        `WITH settings AS (DELETE FROM messages WHERE app_id = $1 AND event = $2)
         DELETE FROM templates WHERE app_id = $1 AND event = $2`,
        [appId, event],
      );
      return Boolean(rowCount);
    });
  }
}
