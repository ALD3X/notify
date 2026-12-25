import type { Content, MessageInput, Style } from './messages';

interface PreviewContent extends Content {
  link: string | null;
}

/** Ce que la personne recevra, calculé par l'API. */
export interface Preview {
  email: { title: string; html: string; text: string } | null;
  push: PreviewContent | null;
  inbox: PreviewContent | null;
}

export interface PreviewInput extends Omit<MessageInput, 'anytime' | 'group'> {
  data: Record<string, string>;
  /** Un habillage pas encore enregistré. logo absent : celui en place. */
  style?: Style & { logo?: string | null };
}
