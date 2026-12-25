import type { Channel, SendStatus } from './sends';

export type Platform = 'web' | 'android' | 'ios';

/** L'app telle que l'assistant l'a enregistrée dans Firebase, par type d'appareil. */
export interface FirebaseApp {
  platform: Platform;
  /** Le package Android ou le bundle ID. */
  identifier: string;
  /** Le fichier à mettre dans l'app, ou les réglages du SDK web en JSON. */
  config: string;
}

/** Le projet Firebase d'une app. La partie secrète de sa clé ne sort jamais de l'API. */
export interface FirebaseLink {
  project: string;
  keyId: string | null;
  /** null si la clé vient d'un fichier du serveur. */
  addedBy: string | null;
  addedAt: string | null;
  apps: FirebaseApp[];
  /** Clé publique, valable pour tout le projet. */
  webPushKey: string | null;
}

export interface TestReport {
  /** Le service tourne en mode simulation : rien n'est vraiment parti. */
  dryRun: boolean;
  results: {
    channel: Channel;
    status: SendStatus;
    error: string | null;
  }[];
}
