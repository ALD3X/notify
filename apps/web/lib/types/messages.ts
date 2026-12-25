import type { Channel } from './sends';

/** title = objet de l'email ou titre du push. */
export interface Content {
  title: string;
  body: string;
}

/** text : du texte simple, habillé par le service. html : envoyé tel quel. */
export type Format = 'text' | 'html';

export interface EmailInput extends Content {
  format: Format;
  /** Le texte du bouton qui ouvre la page du message. */
  button: string | null;
}

/** Réunit les messages qui se suivent de près. */
export interface Group {
  /** Le temps pendant lequel le premier attend les suivants. */
  minutes: number;
  /** Le titre de l'ensemble, qui connaît {{nombre}}. */
  title: string;
}

export interface MessageInput {
  /** Part à toute heure, même en dehors des horaires de l'app. */
  anytime: boolean;
  /** La page à ouvrir : /commandes/{{numero}}, ou une adresse complète. */
  link: string | null;
  /** Le nom sous lequel une personne peut le refuser. null : il part toujours. */
  label: string | null;
  group: Group | null;
  email: EmailInput | null;
  push: Content | null;
  /** Dans la cloche de l'app. */
  inbox: Content | null;
}

/** Un état passé d'un message. */
export interface Version {
  id: string;
  savedAt: string;
  /** null : l'état d'avant la première version gardée. */
  savedBy: string | null;
  /** Ce qui a changé depuis la version précédente. */
  changes: string[];
}

/** Un message qu'une personne peut refuser, et ce qu'elle a choisi. */
export interface Preference {
  event: string;
  label: string;
  /** true : elle le reçoit. Un canal absent n'est pas utilisé par ce message. */
  channels: Partial<Record<Channel, boolean>>;
}

/** Des messages à passer d'un environnement à l'autre. Seule l'API en lit le contenu. */
export interface MessagesFile {
  type: string;
}

/** Ce que changerait l'import d'un fichier. */
export interface Comparison {
  /** L'app d'où il vient. */
  from: string;
  messages: { event: string; state: 'new' | 'changed' | 'same'; changes: string[] }[];
  /** Les messages d'ici que le fichier n'a pas. */
  others: string[];
  /** L'habillage des emails est différent. */
  style: boolean;
}

/** L'habillage des emails d'une app. */
export interface Style {
  color: string;
  footer: string;
  /** Complète les liens qui commencent par /. */
  siteUrl: string | null;
  replyTo: string | null;
}

export interface Message extends MessageInput {
  event: string;
}
