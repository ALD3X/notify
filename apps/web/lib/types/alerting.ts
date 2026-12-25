import type { Level } from './alerts';

export interface AlertRuleInput {
  name: string;
  active: boolean;
  level: Level;
  /** Toutes les apps et le service lui-même. Sinon, ceux qui suivent. */
  everywhere: boolean;
  service: boolean;
  apps: string[];
  /** Attend ce délai, au cas où quelqu'un prenne l'alerte en charge. */
  afterMinutes: number;
  repeatMinutes: number | null;
  roles: string[];
  users: string[];
  byEmail: boolean;
  byPush: boolean;
  channels: string[];
}

export interface AlertRule extends AlertRuleInput {
  id: string;
}

export type ChannelKind = 'teams' | 'slack' | 'webhook';

export interface AlertChannel {
  id: string;
  name: string;
  kind: ChannelKind;
  /** La seule partie de l'adresse qui ressort de l'API. */
  host: string;
  lastAt: string | null;
  lastError: string | null;
}

export interface AlertSettings {
  senderName: string;
  senderEmail: string;
  dashboardUrl: string;
}

export interface Alerting {
  rules: AlertRule[];
  channels: AlertChannel[];
  settings: AlertSettings;
  /** Le service tourne en mode simulation. */
  dryRun: boolean;
}

export interface AlertDevices {
  /** null si l'API n'a pas de ENCRYPTION_KEY. */
  publicKey: string | null;
  devices: { id: string; name: string; addedAt: string }[];
}
