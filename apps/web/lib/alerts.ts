import type { Alert, AlertDelivery, Level } from '@/lib/types';

export const LEVELS: { id: Level; name: string; badge: string; meaning: string }[] = [
  { id: 'log', name: 'Info', badge: 'badge', meaning: 'À garder en trace, sans déranger.' },
  { id: 'warn', name: 'Avertissement', badge: 'badge warning', meaning: 'À surveiller.' },
  { id: 'error', name: 'Erreur', badge: 'badge error', meaning: 'Quelque chose ne marche plus.' },
  { id: 'critical', name: 'Critique', badge: 'badge critical', meaning: 'Plus rien ne marche.' },
];

export const levelOf = (id: Level) => LEVELS.find((level) => level.id === id)!;

export const SERVICE = 'Service de notifications';

export const deliveryName: Record<AlertDelivery['kind'], string> = {
  opened: 'Ouverture',
  raised: 'Aggravation',
  reminder: 'Relance',
  resolved: 'Fin',
};

/** « Résolue par Léa », « Réglée par l'app », « Fermée faute de nouvelles »... */
export function endOf({ resolvedBy, reported, forgotten }: Alert): string {
  if (resolvedBy) return `Résolue par ${resolvedBy}`;
  if (forgotten) return 'Fermée faute de nouvelles';
  return reported ? "Réglée par l'app" : 'Réglée';
}
