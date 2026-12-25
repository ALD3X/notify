import { isDeepStrictEqual } from 'node:util';
import { Injectable } from '@nestjs/common';
import type { Look } from '../style.js';
import { StyleService } from '../style.service.js';
import { MessagesService } from './messages.service.js';
import type { Message } from './messages/message.js';
import { MessageStore } from './messages/store.service.js';
import { differences } from './versions.js';

export const FILE_TYPE = 'notify-messages';

/**
 * Les messages d'une app et l'habillage de ses emails, pour passer d'un environnement à
 * l'autre. L'adresse du site et celle de réponse n'y sont pas : elles changent avec lui.
 */
export interface MessagesFile {
  type: typeof FILE_TYPE;
  app: string;
  messages: Message[];
  style: Required<Look>;
}

export interface Comparison {
  /** L'app d'où vient le fichier. */
  from: string;
  messages: { event: string; state: 'new' | 'changed' | 'same'; changes: string[] }[];
  /** Les messages d'ici que le fichier n'a pas. L'import n'y touche pas. */
  others: string[];
  /** L'habillage du fichier est différent. */
  style: boolean;
}

/** Copie des messages d'un environnement à l'autre. */
@Injectable()
export class CopyService {
  constructor(
    private readonly messages: MessagesService,
    private readonly store: MessageStore,
    private readonly style: StyleService,
  ) {}

  async export(app: string): Promise<MessagesFile> {
    const { color, footer, logo } = await this.style.get(app);
    const file = logo && (await this.style.logo(app, logo.updatedAt));
    return {
      type: FILE_TYPE,
      app,
      messages: await this.store.list(app),
      style: { color, footer, logo: file?.data ?? null },
    };
  }

  /** Ce que l'import changerait. */
  async compare(app: string, file: MessagesFile): Promise<Comparison> {
    const here = await this.export(app);
    const current = new Map(here.messages.map((message) => [message.event, message]));
    const imported = new Set(file.messages.map(({ event }) => event));
    return {
      from: file.app,
      messages: file.messages.map((message) => {
        const before = current.get(message.event);
        const changes = before ? differences(message, before) : [];
        const state = !before ? 'new' : changes.length ? 'changed' : 'same';
        return { event: message.event, state, changes };
      }),
      others: [...current.keys()].filter((event) => !imported.has(event)),
      style: !isDeepStrictEqual(file.style, here.style),
    };
  }

  /** Remplace les messages choisis, et l'habillage si style est vrai. Tout passe, ou rien. */
  async import(
    app: string,
    file: MessagesFile,
    { events, style }: { events: string[]; style: boolean },
    by: string,
  ) {
    const chosen = file.messages.filter(({ event }) => events.includes(event));
    await this.messages.saveAll(app, chosen, by, async (tx) => {
      if (style) await this.style.saveLook(tx, app, file.style);
    });
    return chosen.map(({ event }) => event);
  }
}
