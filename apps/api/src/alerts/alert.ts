import type { Level } from './level.js';

export interface Problem {
  /** null : le service lui-même. */
  app: string | null;
  /** Réunit les répétitions d'un même problème. */
  key: string;
  level: Level;
  title: string;
  detail: string;
}

export interface Alert extends Problem {
  id: string;
  reported: boolean;
  count: number;
  openedAt: Date;
  lastAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedBy: string | null;
  resolvedAt: Date | null;
  /** null : fermée toute seule. */
  resolvedBy: string | null;
  /** Fermée faute de nouvelles : rien ne dit que ce soit réglé. */
  forgotten: boolean;
}

export interface AlertFilter {
  resolved: boolean;
  app?: string;
  /** Dernière ligne de la page précédente. */
  before?: string;
}

export const MAX_REPORTED = 100; // alertes ouvertes à la fois, par app

export const PAGE = 50;

export const COLUMNS = `a.id, a.app_id AS app, a.key, a.reported, a.level, a.title, a.detail, a.count,
  a.opened_at AS "openedAt", a.last_at AS "lastAt",
  a.acknowledged_at AS "acknowledgedAt", a.acknowledged_by AS "acknowledgedBy",
  a.resolved_at AS "resolvedAt", a.resolved_by AS "resolvedBy", a.forgotten`;

/** Les apps lisibles, dans $1 : null pour toutes. Une alerte du service demande de tout lire. */
export const READABLE = '($1::text[] IS NULL OR a.app_id = ANY($1))';
