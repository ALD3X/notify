import type { Right } from '../access.js';
import type { RoleInput } from './account.js';

const RIGHTS: [Right, string][] = [
  ['read', 'lire'],
  ['write', 'modifier'],
  ['delete', 'supprimer'],
];

/** « administration », ou « toutes les apps : lire ; boutique : lire, modifier » */
export function describe({ admin, permissions }: RoleInput): string {
  if (admin) return 'administration';
  const lines = permissions.flatMap((p) => {
    const rights = RIGHTS.filter(([right]) => p[right]).map(([, name]) => name);
    return rights.length ? `${p.app ?? 'toutes les apps'} : ${rights.join(', ')}` : [];
  });
  return lines.join(' ; ') || 'aucun droit';
}
