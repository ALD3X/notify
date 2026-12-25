import type { Format } from '../../email.js';
import type { Channel, Status } from '../../notify/notification.js';
import type { StyleInput } from '../../style.js';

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
export const DEFAULTS: MessageInput = {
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

export type TestResult = { channel: Channel; status: Status; error: string | null };
