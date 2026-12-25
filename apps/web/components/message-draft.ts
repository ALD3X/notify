import type { Content, EmailInput, Group, MessageInput } from '@/lib/types';

const NEW_EMAIL: EmailInput = { title: '', body: '', format: 'text', button: null };
const EMPTY: Content = { title: '', body: '' };
const NEW_GROUP: Group = { minutes: 15, title: '' };

/** Ce que contient le formulaire. Un canal décoché garde son texte, au cas où. */
export interface Draft {
  anytime: boolean;
  link: string;
  /** La personne peut le refuser, sous ce nom. */
  optional: boolean;
  label: string;
  grouped: boolean;
  group: Group;
  emailOn: boolean;
  email: EmailInput;
  pushOn: boolean;
  push: Content;
  inboxOn: boolean;
  inbox: Content;
}

export const toDraft = (message?: MessageInput): Draft => ({
  anytime: message?.anytime ?? false,
  link: message?.link ?? '',
  optional: Boolean(message?.label),
  label: message?.label ?? '',
  grouped: Boolean(message?.group),
  group: message?.group ?? NEW_GROUP,
  emailOn: !message || message.email !== null,
  email: message?.email ?? NEW_EMAIL,
  pushOn: Boolean(message?.push),
  push: message?.push ?? EMPTY,
  inboxOn: Boolean(message?.inbox),
  inbox: message?.inbox ?? EMPTY,
});

/** Le message à enregistrer, sans ce que l'API ignorerait. */
export const toMessage = ({ email, ...draft }: Draft): MessageInput => ({
  anytime: draft.anytime,
  link: draft.link.trim() || null,
  label: (draft.optional && draft.label.trim()) || null,
  // La cloche ne dérange pas : elle montre chaque message.
  group: draft.grouped && (draft.emailOn || draft.pushOn) ? draft.group : null,
  email: draft.emailOn
    ? { ...email, button: (email.format === 'text' && email.button?.trim()) || null }
    : null,
  push: draft.pushOn ? draft.push : null,
  inbox: draft.inboxOn ? draft.inbox : null,
});

export const same = (a: MessageInput, b: MessageInput) =>
  Object.entries(a).every(([key, value]) => {
    const other = b[key as keyof MessageInput];
    return JSON.stringify(sorted(value)) === JSON.stringify(sorted(other));
  });
const sorted = (value: unknown) =>
  value && typeof value === 'object' ? Object.entries(value).sort() : value;
