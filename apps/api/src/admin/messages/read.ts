import { EmailContentDto, PushContentDto } from './content.dto.js';
import { MessageDto } from './message.dto.js';
import { DraftContentDto, StyleDto } from './style.dto.js';

export const readStyle = ({ color, footer, siteUrl, replyTo }: StyleDto) => ({
  color: color.toLowerCase(),
  footer: footer.trim(),
  siteUrl: siteUrl ? new URL(siteUrl).origin : null,
  replyTo: replyTo || null,
});

export const readEmail = ({ title, body, format = 'html', button }: DraftContentDto | EmailContentDto) => ({
  title,
  body,
  format,
  button: (format === 'text' && button?.trim()) || null,
});

const readContent = (content?: PushContentDto | null) =>
  content ? { title: content.title, body: content.body } : null;

export const readMessage = (dto: MessageDto) => {
  const { anytime = false, link = null, label = null, group, email, push, inbox } = dto;
  return {
    anytime,
    link,
    label,
    group: group ? { minutes: group.minutes, title: group.title.trim() } : null,
    email: email ? readEmail(email) : null,
    push: readContent(push),
    inbox: readContent(inbox),
  };
};
