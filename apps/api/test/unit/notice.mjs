export const now = new Date('2026-12-24T12:00:00Z');
export const notice = (more = {}) => ({
  id: 'a1',
  kind: 'opened',
  app: 'boutique',
  level: 'critical',
  title: 'Plus aucun email ne part',
  detail: 'Les 5 derniers ont échoué.',
  count: 1,
  openedAt: new Date('2026-12-24T11:15:00Z'),
  resolvedAt: null,
  resolvedBy: null,
  ...more,
});
export const url = 'https://notifications.exemple.fr';
