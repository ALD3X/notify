import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { publicUrl } from '../config.js';
import { transaction } from '../db.js';
import { compose, type Format, LOGO } from '../email.js';
import { fill } from '../fill.js';
import { isLink, isPage } from '../link.js';
import { type Channel, CHANNELS, NotifyService, type Status } from '../notify.service.js';
import { readLogo, type StyleInput, StyleService } from '../style.service.js';
import { listVersions, readVersion, remember } from './versions.js';

/** title = objet de l'email ou titre du push. */
export interface Content {
  title: string;
  body: string;
}

export interface EmailInput extends Content {
  format: Format;
  /** Le texte du bouton qui ouvre la page du message. */
  button: string | null;
}

export interface Group {
  /** Le temps pendant lequel le premier attend les suivants. */
  minutes: number;
  /** Le titre de l'ensemble, qui connaît {{nombre}}. */
  title: string;
}

/** Ce qu'une app envoie pour un événement. Un canal à null n'est pas envoyé. */
export interface MessageInput {
  /** Part à toute heure, même en dehors des horaires de l'app. */
  anytime: boolean;
  /** La page à ouvrir : /commandes/{{numero}}, ou une adresse complète. */
  link: string | null;
  /** Le nom sous lequel une personne peut le refuser. null : il part toujours. */
  label: string | null;
  /** Réunit ceux qui se suivent de près. null : chacun part seul. */
  group: Group | null;
  email: EmailInput | null;
  push: Content | null;
  /** Dans la cloche de l'app. */
  inbox: Content | null;
}

export interface Message extends MessageInput {
  event: string;
}

/** Une version gardée avant l'arrivée d'un réglage prend sa valeur d'ici. */
const DEFAULTS: MessageInput = {
  anytime: false,
  link: null,
  label: null,
  group: null,
  email: null,
  push: null,
  inbox: null,
};

export interface TestInput {
  email?: string;
  userId?: string;
  data?: Record<string, unknown>;
}

export type StyleDraft = StyleInput & { logo?: string | null };

type TestResult = { channel: Channel; status: Status; error: string | null };

@Injectable()
export class MessagesService {
  constructor(
    private readonly db: Pool,
    private readonly notify: NotifyService,
    private readonly style: StyleService,
  ) {}

  async list(appId: string, db: Pool | PoolClient = this.db): Promise<Message[]> {
    const { rows } = await db.query<{
      event: string;
      anytime: boolean;
      link: string | null;
      label: string | null;
      group: Group | null;
      contents: { email?: EmailInput; push?: Content; inbox?: Content };
    }>(
      `SELECT t.event, COALESCE(m.anytime, false) AS anytime, m.link, m.label,
         CASE WHEN m.group_minutes IS NOT NULL THEN
           json_build_object('minutes', m.group_minutes, 'title', m.group_title) END AS "group",
         json_object_agg(t.channel, CASE t.channel
           WHEN 'email' THEN json_build_object(
             'title', t.title, 'body', t.body, 'format', t.format, 'button', t.button)
           ELSE json_build_object('title', t.title, 'body', t.body) END) AS contents
       FROM templates t LEFT JOIN messages m ON m.app_id = t.app_id AND m.event = t.event
       WHERE t.app_id = $1
       GROUP BY t.event, m.app_id, m.event ORDER BY t.event`,
      [appId],
    );
    return rows.map(({ contents: { email = null, push = null, inbox = null }, ...message }) => ({
      ...message,
      email,
      push,
      inbox,
    }));
  }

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
      await this.rememberCurrent(tx, appId, messages.map(({ event }) => event));
      for (const { event, ...message } of checked) {
        await this.write(tx, appId, event, message);
        await remember(tx, appId, event, message, by);
      }
      await also?.(tx);
    });
  }

  /** Un message écrit avant l'arrivée des versions n'en a pas encore. */
  private async rememberCurrent(tx: PoolClient, appId: string, events: string[]) {
    // Une seule modification à la fois : aucune version ne se perd entre deux.
    await tx.query('SELECT FROM apps WHERE id = $1 FOR NO KEY UPDATE', [appId]);
    for (const { event, ...message } of await this.list(appId, tx)) {
      if (events.includes(event)) await remember(tx, appId, event, message, null);
    }
  }

  private async write(tx: PoolClient, appId: string, event: string, message: MessageInput) {
    const contents = CHANNELS.flatMap((channel) => {
      const content = message[channel];
      return content ? [{ channel, format: 'html', button: null, ...content }] : [];
    });
    await tx.query(
      `INSERT INTO messages (app_id, event, anytime, link, label, group_minutes, group_title)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (app_id, event) DO UPDATE
         SET anytime = EXCLUDED.anytime, link = EXCLUDED.link, label = EXCLUDED.label,
           group_minutes = EXCLUDED.group_minutes, group_title = EXCLUDED.group_title`,
      [
        appId,
        event,
        message.anytime,
        message.link,
        message.label,
        message.group?.minutes ?? null,
        message.group?.title ?? null,
      ],
    );
    await tx.query('DELETE FROM templates WHERE app_id = $1 AND event = $2', [appId, event]);
    await tx.query(
      `INSERT INTO templates (app_id, event, channel, title, body, format, button)
       SELECT $1, $2, t.* FROM json_to_recordset($3)
         AS t (channel text, title text, body text, format text, button text)`,
      [appId, event, JSON.stringify(contents)],
    );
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

  versions(appId: string, event: string) {
    return listVersions(this.db, appId, event);
  }

  async version(appId: string, event: string, id: string): Promise<MessageInput> {
    const content = await readVersion(this.db, appId, event, id);
    if (!content) throw new NotFoundException("Cette version n'existe plus.");
    return { ...DEFAULTS, ...content };
  }

  /** Ce que la personne recevra, par le même code que les envois. */
  async preview(
    appId: string,
    { email, link, label, ...others }: Omit<MessageInput, 'anytime' | 'group'>,
    data: Record<string, unknown>,
    draft?: StyleDraft,
  ) {
    const plain = (channel: 'push' | 'inbox') => {
      const content = others[channel];
      if (!content) return null;
      const { title, body } = content;
      const filled = fill({ channel, title, body, format: 'html', button: null, link }, data);
      return { title: filled.title, body: filled.body, link: filled.link };
    };
    return {
      email: email && (await this.previewEmail(appId, { ...email, link, label }, data, draft)),
      push: plain('push'),
      inbox: plain('inbox'),
    };
  }

  private async previewEmail(
    appId: string,
    { label, ...email }: EmailInput & { link: string | null; label: string | null },
    data: Record<string, unknown>,
    { logo: file, ...draft }: Partial<StyleDraft> = {},
  ) {
    const saved = await this.style.get(appId);
    const logo = file === undefined ? saved.logo : file && readLogo(file);
    const content = fill({ channel: 'email', ...email }, data);
    const site = publicUrl();
    const manage = label && site ? `${site}/preferences/apercu` : null;
    const { html, text } = compose(content, { ...saved, ...draft, logo: logo || null }, manage);
    const image =
      logo && html.includes(LOGO)
        ? file
          ? { type: logo.type, data: file }
          : await this.style.logo(appId, saved.logo!.updatedAt)
        : null;
    return {
      title: content.title,
      text,
      // Dans un aperçu, il n'y a pas de pièce jointe à désigner.
      html: image ? html.replaceAll(LOGO, `data:${image.type};base64,${image.data}`) : html,
    };
  }

  /** Ses versions restent. Renvoie faux si le message n'existait plus. */
  remove(appId: string, event: string): Promise<boolean> {
    return transaction(this.db, async (tx) => {
      await this.rememberCurrent(tx, appId, [event]);
      const { rowCount } = await tx.query(
        `WITH settings AS (DELETE FROM messages WHERE app_id = $1 AND event = $2)
         DELETE FROM templates WHERE app_id = $1 AND event = $2`,
        [appId, event],
      );
      return Boolean(rowCount);
    });
  }

  /**
   * Un vrai envoi, par le même chemin que ceux des apps. On attend le premier
   * essai pour pouvoir afficher l'erreur éventuelle.
   */
  async test(appId: string, event: string, { email, userId, data }: TestInput) {
    const sent = await this.notify.notify(
      appId,
      {
        userId: userId || 'test',
        event,
        idempotencyKey: `test:${randomUUID()}`,
        email: email || undefined,
        data,
      },
      true,
    );
    const ids = sent.flatMap((s) => s.id ?? []);
    let results: TestResult[] = [];
    for (const deadline = Date.now() + 8_000; ; ) {
      const { rows } = await this.db.query<TestResult>(
        `SELECT channel, status, error FROM notifications
         WHERE id = ANY($1) ORDER BY channel`,
        [ids],
      );
      results = rows;
      const settled = rows.every((r) => r.status !== 'queued' || r.error);
      if (settled || Date.now() > deadline) break;
      await sleep(200);
    }
    return { dryRun: process.env.DRY_RUN === 'true', results };
  }
}
