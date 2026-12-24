export const PRESETS = [
  { value: 'live', label: 'Temps réel' },
  { value: 'today', label: "Aujourd'hui" },
  { value: '7', label: '7 jours' },
  { value: '30', label: '30 jours' },
  { value: '90', label: '90 jours' },
];

/** Une période toute faite, ou deux dates incluses (AAAA-MM-JJ). */
export type Period = { period: string } | { from: string; to: string };

export type Params = Record<string, string | string[] | undefined>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Période demandée dans l'URL, 30 jours par défaut. */
export function readPeriod({ period, from, to }: Params): Period {
  if (typeof from === 'string' && typeof to === 'string' && DAY.test(from) && DAY.test(to)) {
    return { from, to };
  }
  const preset = PRESETS.find((p) => p.value === period);
  return { period: preset?.value ?? '30' };
}

export const isPreset = (period: Period, value: string) =>
  'period' in period && period.period === value;

/** Secondes entre deux mises à jour, ou null si la période est terminée. */
export function refreshDelay(period: Period, end: string) {
  if (isPreset(period, 'live')) return 3;
  if (isPreset(period, 'today')) return 10;
  return new Date(end) > new Date() ? 60 : null;
}

/** À quoi se comparent les évolutions affichées. */
export function comparedTo(period: Period) {
  if (isPreset(period, 'live')) return "à l'heure précédente";
  if (isPreset(period, 'today')) return 'à hier à la même heure';
  if ('period' in period) return `aux ${period.period} jours précédents`;
  return 'à la même durée juste avant';
}

export function withQuery(path: string, params: Params) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (typeof value === 'string' && value) query.set(name, value);
  }
  return query.size ? `${path}?${query}` : path;
}
