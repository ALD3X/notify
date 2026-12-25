import { Injectable } from '@nestjs/common';
import { publicUrl } from '../../config.js';
import { LOGO } from '../../email-page.js';
import { compose } from '../../email.js';
import { fill } from '../../fill.js';
import { readLogo } from '../../style.js';
import { StyleService } from '../../style.service.js';
import type { EmailInput, MessageInput, StyleDraft } from './message.js';

@Injectable()
export class MessagePreviews {
  constructor(private readonly style: StyleService) {}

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
}
