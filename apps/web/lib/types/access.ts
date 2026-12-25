export type Right = 'read' | 'write' | 'delete';

/** Ce que la personne connectée peut faire d'une app, en plus de la lire. */
export interface Rights {
  write: boolean;
  delete: boolean;
}

/** Ce que propose la page de connexion. */
export interface LoginOptions {
  /** Le nom du compte d'entreprise, comme Microsoft. null s'il n'y en a pas. */
  sso: string | null;
  /** Faux si l'entreprise impose son compte. */
  passwords: boolean;
}

export interface Session extends LoginOptions {
  email: string;
  /** Cette personne se sert d'un mot de passe. */
  password: boolean;
  /** Peut gérer les personnes et les rôles. */
  admin: boolean;
  createApps: boolean;
  timezone: string;
  /** Alertes ouvertes que personne n'a prises en charge. */
  waitingAlerts: number;
}

export interface Permission extends Record<Right, boolean> {
  /** null = toutes les apps, y compris les prochaines. */
  app: string | null;
}

export interface RoleInput {
  name: string;
  /** Donne tous les droits, et la gestion des personnes et des rôles. */
  admin: boolean;
  permissions: Permission[];
}

export interface Role extends RoleInput {
  id: string;
  users: string[];
}

export interface User {
  email: string;
  /** Les identifiants de ses rôles. */
  roles: string[];
  /** Parmi ses rôles, ceux que lui donne un groupe de l'entreprise. */
  groupRoles: string[];
  /** Faux tant que la personne n'est jamais venue. */
  active: boolean;
  /** Se connecte avec le compte de l'entreprise. */
  sso: boolean;
  invitedUntil: string | null;
  lastLoginAt: string | null;
}

export interface HistoryEntry {
  id: string;
  at: string;
  email: string;
  action: string;
  app: string | null;
  target: string | null;
  detail: string | null;
}
