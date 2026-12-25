import { withQuery } from './period';
import type {
  Alert,
  AlertDelivery,
  Alerting,
  AlertRuleInput,
  ChannelKind,
  Level,
  Role,
} from './types';

export const LEVELS: { id: Level; name: string; badge: string; meaning: string }[] = [
  { id: 'log', name: 'Info', badge: 'badge', meaning: 'À garder en trace, sans déranger.' },
  { id: 'warn', name: 'Avertissement', badge: 'badge warning', meaning: 'À surveiller.' },
  { id: 'error', name: 'Erreur', badge: 'badge error', meaning: 'Quelque chose ne marche plus.' },
  { id: 'critical', name: 'Critique', badge: 'badge critical', meaning: 'Plus rien ne marche.' },
];

export const levelOf = (id: Level) => LEVELS.find((level) => level.id === id)!;

export const SERVICE = 'Service de notifications';

export const channelKindName: Record<ChannelKind, string> = {
  teams: 'Teams',
  slack: 'Slack',
  webhook: 'Webhook',
};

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

/** Où comprendre ou corriger un problème repéré par le service. admin : la personne l'est. */
export function nextStep({ app, key, reported, canChange }: Alert, admin = false) {
  if (admin && !app && ['refused:microsoft', 'microsoft-key'].includes(key)) {
    return { href: '/admin/microsoft', text: 'Changer le secret de Microsoft 365' };
  }
  if (admin && !app && ['sso', 'sso-key'].includes(key)) {
    return { href: '/admin/sso', text: "Corriger la connexion d'entreprise" };
  }
  if (!app || reported) return null;
  const page = `/apps/${encodeURIComponent(app)}`;
  const log = (state: string) => withQuery(`${page}/log`, { period: 'today', state });
  switch (key) {
    case 'failures:email':
    case 'failures:push':
    case 'refused:email':
    case 'refused:push':
    case 'refused:apns':
    case 'refused:mailbox':
      return { href: log('failed'), text: 'Voir les échecs du jour dans le journal' };
    case 'bounces':
      return { href: log('rejected'), text: 'Voir les emails rejetés du jour dans le journal' };
    case 'unknown-event':
      return canChange ? { href: `${page}/new-message`, text: 'Écrire ce message' } : null;
    case 'limit':
    case 'paused':
      return { href: page, text: 'Voir les envois suspendus' };
    case 'volume':
    case 'repeats':
      return {
        href: withQuery(page, { period: 'today' }),
        text: "Voir les envois du jour et leurs destinataires",
      };
    case 'blanks':
      return { href: `${page}/messages`, text: "Voir les messages de l'app" };
    case 'mailbox':
      return { href: log('queued'), text: 'Voir les messages qui attendent' };
    case 'refused:sender':
      return { href: `${page}/settings#microsoft`, text: 'Voir les adresses ouvertes à cette app' };
    case 'silence':
      return { href: `${page}/settings`, text: "Voir ses clés d'accès et leur dernier appel" };
    default:
      return null;
  }
}

/** 15 minutes, 1 heure, 4 heures */
export const delay = (minutes: number) =>
  minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 heure' : `${minutes / 60} heures`;

const list = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} et ${items.at(-1)}` : (items[0] ?? '');

/** Ce que fait une règle, en trois morceaux de phrase. */
export function describeRule(
  rule: AlertRuleInput,
  roles: Pick<Role, 'id' | 'name'>[],
  channels: { id: string; name: string }[],
) {
  const named = <T extends { id: string; name: string }>(ids: string[], among: T[]) =>
    among.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
  const people = [...named(rule.roles, roles), ...rule.users];
  const ways = [rule.byEmail && 'email', rule.byPush && 'push'].filter(Boolean).join(' et ');
  return {
    scope: rule.everywhere
      ? 'Toutes les apps et le service'
      : list([...rule.apps, ...(rule.service ? ['le service'] : [])]) || 'Aucune app',
    when: [
      rule.afterMinutes
        ? `Après ${delay(rule.afterMinutes)} sans prise en charge`
        : 'Tout de suite',
      rule.repeatMinutes && `puis toutes les ${delay(rule.repeatMinutes).replace(/^1 heure$/, 'heures')}`,
    ]
      .filter(Boolean)
      .join(', '),
    who:
      [people.length && `${list(people)}, par ${ways || 'aucun moyen'}`, list(named(rule.channels, channels))]
        .filter(Boolean)
        .join('. Salon : ') || 'Personne',
  };
}

/** Pourquoi une alerte grave pourrait n'atteindre personne. null si tout est couvert. */
export function gapIn({ rules, settings }: Alerting): string | null {
  const active = rules.filter((rule) => rule.active);
  const byOther = (rule: AlertRuleInput) => rule.byPush || rule.channels.length > 0;
  if (!active.length) return "Aucune règle n'est active : personne n'est prévenu.";
  if (!settings.senderEmail && !active.some((rule) => rule.channels.length > 0)) {
    return "Aucun email d'alerte ne part tant que leur expéditeur n'est pas choisi.";
  }
  if (!active.some(byOther)) {
    return "Toutes vos alertes passent par email. Si SendGrid tombe, elles ne partiront pas non plus : ajoutez un salon ou des push.";
  }
  return null;
}
