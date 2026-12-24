export type Right = 'read' | 'write' | 'delete';

export interface Permission {
  /** null = toutes les apps, y compris les prochaines. */
  app: string | null;
  read: boolean;
  write: boolean;
  delete: boolean;
}

/** Ce qu'une personne peut faire, tous ses rôles réunis. */
export class Access {
  constructor(
    readonly admin: boolean,
    private readonly permissions: Permission[],
  ) {}

  /** Sans app, le droit doit porter sur toutes les apps. */
  can(right: Right, app?: string): boolean {
    return (
      this.admin ||
      this.permissions.some((p) => p[right] && (p.app === null || p.app === app))
    );
  }

  /** Ce que la personne peut faire de plus que lire. */
  on(app: string) {
    return { write: this.can('write', app), delete: this.can('delete', app) };
  }

  /** Les apps que ce droit couvre, ou null pour toutes. */
  apps(right: Right): string[] | null {
    if (this.can(right)) return null;
    return [...new Set(this.permissions.flatMap((p) => (p[right] && p.app) || []))];
  }
}
