import type { Rights } from './access';
import type { FirebaseLink } from './firebase';
import type { Message, Style } from './messages';

export interface App {
  id: string;
  /** Ses envois sont suspendus. */
  paused: boolean;
  rights: Rights;
}

export interface ApiKey {
  id: string;
  name: string;
  /** Début de la clé, vide pour les plus anciennes. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Les heures où une app envoie, chaque jour. */
export interface Hours {
  from: string;
  to: string;
}

/** Ce qui envoie les emails. */
export type Provider = 'sendgrid' | 'microsoft';

export interface AppDetails {
  id: string;
  senderName: string;
  senderEmail: string;
  /** Ce qui envoie ses emails, sauf ceux où elle choisit une boîte Microsoft. */
  provider: Provider;
  /** Les adresses depuis lesquelles elle peut écrire par Microsoft 365. */
  senders: string[];
  /** Le service est relié à Microsoft 365. */
  microsoft: boolean;
  style: Style & { logo: boolean };
  firebase: FirebaseLink | null;
  /** Les projets Firebase déjà reliés à d'autres apps. */
  otherProjects: { project: string; apps: string[] }[];
  /** Faux si l'API n'a pas de ENCRYPTION_KEY. */
  canSaveFirebaseKey: boolean;
  /** Le service tourne en mode simulation. */
  dryRun: boolean;
  /** Faux si l'API n'a pas de PUBLIC_URL. */
  canUnsubscribe: boolean;
  devices: number;
  /** Messages acceptés et pas encore partis. */
  waiting: number;
  pausedAt: string | null;
  /** null : suspendue par sa limite. */
  pausedBy: string | null;
  /** Messages par heure. null : sans limite. */
  hourlyLimit: number | null;
  /** null : à toute heure. */
  hours: Hours | null;
  keys: ApiKey[];
  messages: Message[];
  timezone: string;
  rights: Rights;
}
