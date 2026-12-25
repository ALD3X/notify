import type { Alert } from '@/lib/types';
import { withQuery } from './period';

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
