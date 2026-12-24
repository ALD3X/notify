import type { Permission, Right, RoleInput } from './types';

export const RIGHTS: { id: Right; name: string; covers: string }[] = [
  {
    id: 'read',
    name: 'Lire',
    covers: "les statistiques, le journal, les messages et les réglages, sans aucun secret",
  },
  {
    id: 'write',
    name: 'Modifier',
    covers:
      "les messages, les réglages, les clés d'accès et les push. Suspendre ou renvoyer des envois, traiter les alertes",
  },
  { id: 'delete', name: 'Supprimer', covers: "un message, une clé, ou l'app entière" },
];

const EVERYWHERE = 'Toutes les apps';

/** Les droits de plusieurs rôles réunis : une ligne par app, « toutes les apps » en premier. */
export function combine(roles: RoleInput[]): { admin: boolean; permissions: Permission[] } {
  const all = roles.flatMap((role) => role.permissions);
  const merge = (app: string | null): Permission => {
    // Ce qui vaut pour toutes les apps vaut aussi pour celle-ci.
    const own = all.filter((p) => p.app === null || p.app === app);
    const has = (right: Right) => own.some((p) => p[right]);
    return { app, read: has('read'), write: has('write'), delete: has('delete') };
  };
  const everywhere = merge(null);
  const apps = [...new Set(all.flatMap((p) => p.app ?? []))].sort().map(merge);
  const more = apps.filter((p) => RIGHTS.some(({ id }) => p[id] && !everywhere[id]));
  return {
    admin: roles.some((role) => role.admin),
    permissions: everywhere.read ? [everywhere, ...more] : more,
  };
}

/** « Toutes les apps : lire. boutique : lire, modifier. » */
export function describeRole({ admin, permissions }: RoleInput): string {
  if (admin) return 'Tous les droits, et la gestion des personnes et des rôles.';
  const lines = permissions.map((p) => {
    const names = RIGHTS.filter(({ id }) => p[id]).map(({ name }) => name.toLowerCase());
    return `${p.app ?? EVERYWHERE} : ${names.join(', ')}.`;
  });
  return lines.join(' ') || 'Aucun droit.';
}
