/** Une valeur du graphique. at = heure locale, AAAA-MM-JJTHH:MM. */
export interface Point {
  at: string;
  email: number;
  push: number;
  failed: number;
}

export type Bucket = 'minute' | 'hour' | 'day' | 'week';

/** Suivi des emails par SendGrid. Reste à zéro tant que son webhook n'est pas branché. */
export interface Tracking {
  /** Partis par Microsoft 365 et par le serveur de secours, qui ne donnent pas de nouvelles. */
  microsoft: number;
  backup: number;
  delivered: number;
  opened: number;
  clicked: number;
  rejected: number;
  complained: number;
}

export interface Totals extends Tracking {
  email: number;
  push: number;
  /** Affichés dans la cloche, et lus. Rien n'est envoyé : ils ne comptent pas ailleurs. */
  inbox: number;
  read: number;
  failed: number;
  skipped: number;
  /** Partis après au moins un échec. */
  retried: number;
  users: number;
  /** Délais en secondes entre la demande de l'app et l'envoi. */
  median: number | null;
  p95: number | null;
}

export interface AppStats {
  id: string;
  firebaseProject: string | null;
  totals: Totals | null;
  previous: Totals | null;
  series: Point[];
}
