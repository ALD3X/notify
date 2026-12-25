const number = new Intl.NumberFormat('fr-FR');

export const formatCount = (n: number) => number.format(n);

/** "1 échec", "3 échecs" : en français, 0 et 1 sont au singulier. */
export const plural = (n: number, one: string, many: string) =>
  `${formatCount(n)}\u00a0${n < 2 ? one : many}`;

/** Un guillemet reste toujours sur la ligne du mot qu'il entoure. */
export const keepQuotes = (text: string) =>
  text.replaceAll('« ', '«\u00a0').replaceAll(' »', '\u00a0»');

const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export const formatDecimal = (n: number) => decimal.format(n);

const percent = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** "97,3 %", ou un tiret quand il n'y a rien à mesurer. */
export const formatShare = (part: number, whole: number) =>
  whole ? percent.format(part / whole) : '–';

/** "750 ms", "2,4 s", "3 min", "2 h", "5 j" */
export function formatDuration(seconds: number | null) {
  if (seconds === null) return '–';
  if (seconds < 0.995) return `${Math.round(seconds * 100) * 10}\u00a0ms`;
  if (seconds < 60) return `${formatDecimal(seconds)}\u00a0s`;
  if (seconds < 3_600) return `${Math.round(seconds / 60)}\u00a0min`;
  if (seconds < 86_400) return `${Math.round(seconds / 3_600)}\u00a0h`;
  return `${Math.round(seconds / 86_400)}\u00a0j`;
}

export const channelName = { email: 'Email', push: 'Push', inbox: 'Cloche' } as const;
