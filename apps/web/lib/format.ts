import type { Bucket } from './types';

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

// Les points du graphique arrivent en heure locale : aucune conversion à faire.
const local = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' });
  return (at: string) => format.format(new Date(`${at}Z`));
};
const time = local({ hour: '2-digit', minute: '2-digit' });
const hour = local({ hour: 'numeric' });
const shortDay = local({ day: 'numeric', month: 'short' });
const longDay = local({ weekday: 'long', day: 'numeric', month: 'long' });
const dayOnly = local({ day: 'numeric', month: 'long' });

/** Sous le graphique. */
export function formatTick(at: string, bucket: Bucket, severalDays: boolean) {
  if (bucket === 'minute') return time(at);
  if (bucket === 'hour') {
    return severalDays && at.endsWith('T00:00') ? shortDay(at) : hour(at);
  }
  return shortDay(at);
}

/** Dans l'info-bulle et le tableau. */
export const formatPoint = (at: string, bucket: Bucket) =>
  ({
    minute: () => time(at),
    hour: () => `${longDay(at)}, ${hour(at)}`,
    day: () => longDay(at),
    week: () => `semaine du ${dayOnly(at)}`,
  })[bucket]();

export const bucketName: Record<Bucket, string> = {
  minute: 'minute',
  hour: 'heure',
  day: 'jour',
  week: 'semaine',
};

/** "Du 24 nov. au 23 déc. 2026", "Le 23 déc. 2026", "De 18:55 à 19:54" */
export function formatRange(from: string, to: string, bucket: Bucket, timeZone: string) {
  const last = new Date(new Date(to).getTime() - 1); // la fin est exclue
  if (bucket === 'minute') {
    const at = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short', timeZone });
    return `De ${at.format(new Date(from))} à ${at.format(last)}`;
  }
  const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone });
  const [start, end] = [day.format(new Date(from)), day.format(last)];
  if (start === end) return `Le ${start}`;
  // L'année ne s'écrit qu'une fois, sauf si la période en touche deux.
  const year = end.slice(-5);
  return `Du ${start.endsWith(year) ? start.slice(0, -5) : start} au ${end}`;
}

const dateTime = (options: Intl.DateTimeFormatOptions) => (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('fr-FR', { ...options, timeZone }).format(new Date(iso));

export const formatDateTime = dateTime({
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
/** "24 déc. à 08:00", dans une phrase. */
export const formatMoment = (iso: string, timeZone: string) =>
  formatDateTime(iso, timeZone).replace(', ', ' à ');
export const formatExact = dateTime({
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
export const formatClock = dateTime({ timeStyle: 'medium' });

export const channelName = { email: 'Email', push: 'Push', inbox: 'Cloche' } as const;
