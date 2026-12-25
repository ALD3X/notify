import type { Totals } from '@/lib/types';

export const sentOf = (t: Totals | null) => (t ? t.email + t.push : 0);

/** Part des messages partis parmi ceux qui ont abouti ou échoué. */
export const successOf = (t: Totals | null) => {
  const sent = sentOf(t);
  const tried = sent + (t?.failed ?? 0);
  return tried ? sent / tried : null;
};
/** Les emails partis sans SendGrid : aucune nouvelle ne viendra. */
export const untrackedOf = (t: Pick<Totals, 'microsoft' | 'backup'>) => t.microsoft + t.backup;

/** Part des emails livrés parmi ceux dont SendGrid a donné des nouvelles. */
export const deliveryOf = (t: Totals | null) =>
  t && t.delivered + t.rejected ? t.delivered / (t.delivered + t.rejected) : null;
