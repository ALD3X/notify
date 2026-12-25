/** Du moins au plus grave. */
export type Level = 'log' | 'warn' | 'error' | 'critical';

export interface Alert {
  id: string;
  /** null : le service de notifications lui-même. */
  app: string | null;
  key: string;
  /** Signalée par l'app, et non repérée par le service. */
  reported: boolean;
  level: Level;
  title: string;
  detail: string;
  count: number;
  openedAt: string;
  lastAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  /** null : fermée toute seule. */
  resolvedBy: string | null;
  /** Fermée faute de nouvelles : rien ne dit que ce soit réglé. */
  forgotten: boolean;
  /** La personne peut la prendre en charge et la résoudre. */
  canChange: boolean;
}

export type Via = 'email' | 'push' | 'channel';

export interface AlertDelivery {
  kind: 'opened' | 'raised' | 'reminder' | 'resolved';
  level: Level;
  via: Via;
  target: string;
  createdAt: string;
  sentAt: string | null;
  error: string | null;
}

export interface AlertDetails extends Alert {
  deliveries: AlertDelivery[];
}
